import { randomUUID } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { authenticate, optionalAuth, requireRoles } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/error.js';
import { acceptsPayment, createAppointment, feeFor, slotBookingStats, validateSlotForBooking, type CreateAppointmentInput } from '../services/appointments.js';
import { assistantDoctorName, runAssistantLookup } from '../services/assistantLookup.js';
import { chatSchema, planAssistantLookup } from '../services/assistantModel.js';
import { gatewayHttpsReady } from '../services/gateway.js';
import { sessionAvailability } from '../services/sessionPlanning.js';
import { dateToIso, timeTo12h, timeToHm } from '../utils/dateTime.js';

const router = Router();
const minute = 60_000;
const limits = new Map<string, { count: number; expires: number }>();
const requestsPerMinute: RequestHandler = (req, _res, next) => {
  const now = Date.now();
  const key = req.user ? `patient:${req.user.id}` : `public:${req.ip}`;
  for (const [id, limit] of limits) if (limit.expires <= now) limits.delete(id);
  const current = limits.get(key);
  if ((current?.count ?? 0) >= 12 || (!current && limits.size >= 2_000)) {
    next(new HttpError(429, 'Too many assistant requests. Try again in a minute.'));
    return;
  }
  limits.set(key, { count: (current?.count ?? 0) + 1, expires: current?.expires ?? now + minute });
  next();
};

router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

router.post('/chat', optionalAuth, (req, _res, next) => {
  if (req.headers.authorization && !req.user) return next(new HttpError(401, 'Invalid or expired authentication session.'));
  if (req.user && req.user.role !== 'patient') return next(new HttpError(403, 'This assistant is available to visitors and patients.'));
  next();
}, requestsPerMinute, asyncHandler(async (req, res) => {
  const chat = chatSchema.parse(req.body);
  const language = chat.language ?? (/\p{Script=Bengali}/u.test(chat.message) ? 'bn' : 'en');
  const abort = new AbortController();
  const cancel = () => abort.abort();
  res.once('close', cancel);
  try {
    const plan = await planAssistantLookup(chat, abort.signal);
    if (abort.signal.aborted) return;
    res.json({ ...await runAssistantLookup(plan, language, req.user), language });
  } finally {
    res.off('close', cancel);
  }
}));

const bookingSchema = z.object({
  slot: z.string().regex(/^[1-9]\d{0,18}$/),
  visit: z.enum(['first', 'followup', 'report']),
  payment: z.enum(['cash', 'online']),
}).strict();
type BookingReceipt = { id: string; reference: string; status: string; consultation_time_12h: string | null };
interface Review {
  userId: bigint;
  version: number;
  expires: number;
  slotId: bigint;
  visit: string;
  payment: string;
  terms: NonNullable<CreateAppointmentInput['reviewedTerms']>;
  result?: Promise<BookingReceipt>;
}
const reviews = new Map<string, Review>();

router.post('/bookings/review', authenticate, requireRoles('patient'), requestsPerMinute, asyncHandler(async (req, res) => {
  const booking = bookingSchema.parse(req.body);
  const user = req.user!;
  const slotId = BigInt(booking.slot);
  if (slotId > 9223372036854775807n) throw new HttpError(404, 'Consultation session not found.');
  const slot = await prisma.appointmentSlot.findUnique({
    where: { id: slotId },
    include: {
      doctor: { include: { user: { select: { firstName: true, lastName: true, username: true, isActive: true } }, department: true, chamber: true } },
      ...slotBookingStats,
    },
  });
  if (!slot) throw new HttpError(404, 'Consultation session not found.');
  validateSlotForBooking(slot);
  const available = sessionAvailability(slot, slot._count.appointments, slot.appointments);
  if (available.remaining === 0) throw new HttpError(409, 'This consultation session is full.');
  if (!acceptsPayment(slot.doctor.acceptedPaymentMethods, booking.payment) || (booking.payment === 'online' && !gatewayHttpsReady())) {
    throw new HttpError(400, 'Select an available payment method.');
  }
  const fee = await feeFor(slot.doctor, booking.visit, { patient: user, appointmentDate: slot.date });
  const now = Date.now();
  for (const [token, review] of reviews) if (review.expires <= now) reviews.delete(token);
  if (reviews.size >= 500) throw new HttpError(429, 'Too many pending reviews. Try again in a moment.');
  const token = randomUUID();
  const date = dateToIso(slot.date);
  reviews.set(token, {
    userId: user.id, version: user.sessionVersion, expires: now + 5 * minute, slotId,
    visit: booking.visit, payment: booking.payment,
    terms: {
      fee, doctorId: slot.doctorId, date, start: timeToHm(slot.startTime), end: timeToHm(slot.endTime),
      paymentPolicy: slot.doctor.paymentPolicy, paymentDeadlineHours: slot.doctor.paymentDeadlineHours,
      consultationTime: available.next ? timeToHm(available.next.consultationTime) : null,
    },
  });
  res.json({
    token, doctor: assistantDoctorName(slot.doctor), date, start: timeTo12h(slot.startTime), end: timeTo12h(slot.endTime), fee,
    consultation_time_12h: available.next ? timeTo12h(available.next.consultationTime) : null,
  });
}));

router.post('/bookings/confirm', authenticate, requireRoles('patient'), requestsPerMinute, asyncHandler(async (req, res) => {
  const { token } = z.object({ token: z.string().uuid(), confirmed: z.literal(true) }).strict().parse(req.body);
  const user = req.user!;
  const review = reviews.get(token);
  if (!review || review.expires <= Date.now() || review.userId !== user.id || review.version !== user.sessionVersion) {
    throw new HttpError(409, 'This booking review expired or is unavailable. Review the appointment again.');
  }
  if (!review.result) {
    if (review.payment === 'online' && !gatewayHttpsReady()) throw new HttpError(409, 'Online payment is temporarily unavailable.');
    review.result = createAppointment({
      actor: user, slotId: review.slotId, visitType: review.visit, paymentMethod: review.payment, reviewedTerms: review.terms,
    }).then((booking) => ({
      id: String(booking.id), reference: booking.reference, status: booking.status,
      consultation_time_12h: booking.consultationTime ? timeTo12h(booking.consultationTime) : null,
    }))
      .catch((error: unknown) => {
        reviews.delete(token);
        throw error;
      });
  }
  res.status(201).json(await review.result);
}));

export default router;
