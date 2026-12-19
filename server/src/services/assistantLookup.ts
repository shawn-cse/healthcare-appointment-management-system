import type { Prisma, User } from '@prisma/client';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { HttpError } from '../middleware/error.js';
import { slotBookingStats, validateSlotForBooking } from './appointments.js';
import type { AssistantTool, HospitalFact } from './assistantModel.js';
import { appointmentStart, sessionAvailability } from './sessionPlanning.js';
import { dateToIso, localTodayDate, parseIsoDate, parseTimeStr, timeTo12h } from '../utils/dateTime.js';

type Localize = (en: string, bn: string) => string;
export const localize = (language: 'en' | 'bn'): Localize => (en, bn) => language === 'bn' ? bn : en;

interface Card {
  title: string;
  lines: string[];
  href?: string;
  slot?: string;
  doctor?: string;
  request?: { id: string; category: 'cancel_appointment' | 'reschedule' };
}

interface Answer {
  text: string;
  focus?: string;
  cards?: Card[];
  links?: { href: string; label: string }[];
}

const publicDoctor: Prisma.DoctorProfileWhereInput = {
  isAvailable: true, user: { isActive: true, role: 'doctor' },
  AND: [
    { OR: [{ departmentId: null }, { department: { isActive: true } }] },
    { OR: [{ chamberId: null }, { chamber: { isActive: true } }] },
  ],
};
const publicDepartment: Prisma.DepartmentWhereInput = { isActive: true, doctors: { some: publicDoctor } };
const activeStaff: Prisma.UserWhereInput = { isActive: true, role: { in: ['doctor', 'receptionist', 'admin'] } };
const doctorNameFields = { firstName: true, lastName: true, username: true } as const;
export function assistantDoctorName(doctor: { titlePrefix: string; user: { firstName: string; lastName: string; username: string } }) {
  const name = [doctor.user.firstName, doctor.user.lastName].filter(Boolean).join(' ') || doctor.user.username;
  return `${doctor.titlePrefix || 'Dr.'} ${name}`;
}

const publicDoctorFields = {
  id: true, titlePrefix: true, user: { select: doctorNameFields },
  department: { select: { name: true } },
  chamber: { select: { roomNumber: true, address: true, contactNumber: true, building: true, floor: true } },
  designation: true, qualifications: true, institute: true, experienceYears: true,
  initialFee: true, followupFee: true, followupWithinDays: true, reportFee: true, reportWithinDays: true,
  acceptedPaymentMethods: true, bookingWindowHours: true, bookingNoticeHours: true, bookingAdvanceDays: true,
  paymentPolicy: true, paymentDeadlineHours: true, cancelFeeMode: true, cancelFeeValue: true,
} satisfies Prisma.DoctorProfileSelect;

function queryTerms(query = '') {
  return [...new Set(query.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((word) => word.length >= 2 && !['dr', 'doctor', 'prof', 'md', 'ডা', 'ডাক্তার'].includes(word)))].slice(0, 7);
}

function doctorWords(value: string) {
  return value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

const departmentSearchWords = new Set([
  'a', 'an', 'and', 'are', 'can', 'clinic', 'department', 'do', 'for', 'green', 'handle', 'have', 'hospital',
  'in', 'is', 'me', 'of', 'please', 'related', 'specialize', 'specialty', 'the', 'to', 'treat', 'what', 'where',
  'which', 'who', 'you', 'your',
]);

export async function findPublicDepartmentMention(message: string, searchDescriptions = false) {
  const words = ` ${doctorWords(message).join(' ')} `;
  const departments = await prisma.department.findMany({
    where: publicDepartment,
    select: { name: true, slug: true, description: true },
  });
  const named = departments.sort((a, b) => b.name.length - a.name.length).find(({ name, slug }) =>
    [name, slug].some((value) => words.includes(` ${doctorWords(value).join(' ')} `)));
  if (named || !searchDescriptions) return named?.name;
  const stem = (word: string) => word.length >= 5 ? word.replace(/s$/u, '') : word;
  const terms = doctorWords(message).map(stem).filter((word) => word.length >= 3 && !departmentSearchWords.has(word));
  if (!terms.length) return;
  const matches = departments.filter(({ description }) => {
    const keywords = new Set(doctorWords(description).map(stem));
    return terms.every((term) => keywords.has(term));
  });
  return matches.length === 1 ? matches[0].name : undefined;
}

async function matchingDepartmentIds(query: string, where: Prisma.DepartmentWhereInput) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];
  const departments = await prisma.department.findMany({
    where: { ...where, name: { startsWith: normalized } },
    select: { id: true, name: true },
  });
  return departments.filter(({ name }) => {
    const candidate = name.toLowerCase();
    return candidate === normalized || candidate.startsWith(`${normalized} `);
  }).map(({ id }) => id);
}

export async function findDoctorMention(text: string, allowSingleName: boolean) {
  const words = doctorWords(text);
  const terms = [...new Set(words)].filter((word) => word.length >= 3 &&
    !['the', 'doctor', 'what', 'where', 'about', 'appointment', 'consultation', 'available', 'fee', 'time', 'chamber'].includes(word))
    .slice(0, 16);
  if (!terms.length) return;
  const doctors = await prisma.doctorProfile.findMany({
    where: { AND: [publicDoctor, { OR: terms.flatMap((term) => [
      { user: { firstName: { contains: term } } },
      { user: { lastName: { contains: term } } },
      { user: { username: { contains: term } } },
    ]) }] },
    select: { id: true, user: { select: doctorNameFields } },
  });
  const message = ` ${words.join(' ')} `;
  const candidates = doctors.map((doctor) => {
    const name = [doctor.user.firstName, doctor.user.lastName].filter(Boolean).join(' ') || doctor.user.username;
    const nameWords = doctorWords(name);
    const fullName = nameWords.length > 1 && message.includes(` ${nameWords.join(' ')} `);
    const username = doctorWords(doctor.user.username);
    const fullUsername = username.length > 1 && message.includes(` ${username.join(' ')} `);
    const single = allowSingleName && nameWords.some((word) => terms.includes(word));
    return { id: doctor.id, name, score: fullName || fullUsername ? 2 : single ? 1 : 0 };
  });
  const exact = candidates.filter(({ score }) => score === 2);
  if (exact.length) return exact.length === 1 ? exact[0] : undefined;
  const partial = candidates.filter(({ score }) => score === 1);
  return partial.length === 1 ? partial[0] : undefined;
}

async function matchingDoctors(plan: AssistantTool) {
  const terms = queryTerms(plan.query);
  const departmentIds = plan.query && plan.doctorId === undefined
    ? await matchingDepartmentIds(plan.query, { isActive: true })
    : [];
  const where: Prisma.DoctorProfileWhereInput = {
    AND: [
      publicDoctor,
      ...(plan.doctorId === undefined ? [] : [{ id: plan.doctorId }]),
      ...(plan.gender ? [{ gender: plan.gender }] : []),
      ...(plan.doctorId !== undefined ? [] : departmentIds.length ? [{ departmentId: { in: departmentIds } }] : terms.map((part) => ({
        OR: [
          { user: { firstName: { contains: part } } }, { user: { lastName: { contains: part } } },
          { user: { username: { contains: part } } }, { department: { name: { contains: part } } },
          { designation: { contains: part } }, { qualifications: { contains: part } }, { institute: { contains: part } },
        ],
      }))),
    ],
  };
  const order: Prisma.DoctorProfileOrderByWithRelationInput = plan.order === 'fee_asc'
    ? { initialFee: 'asc' } : plan.order === 'experience' ? { experienceYears: 'desc' } : { id: 'asc' };
  return prisma.doctorProfile.findMany({ where, select: publicDoctorFields, orderBy: [order, { id: 'asc' }], take: 7 });
}

const doctorLink = (id: bigint) => `/doctors/${id}`;
const taka = (amount: unknown) => `৳${Number(amount).toLocaleString('en-BD')}`;
const paymentName = (value: string, t: Localize) => value === 'cash' ? t('Reception counter', 'রিসেপশন কাউন্টার') : t('Online', 'অনলাইন');
const quantity = (count: number, singular: string) => `${count} ${singular}${count === 1 ? '' : 's'}`;

async function doctorAnswer(plan: AssistantTool, t: Localize): Promise<Answer> {
  const doctors = await matchingDoctors(plan);
  const cards = doctors.slice(0, 6).map((d): Card => {
    const name = assistantDoctorName(d);
    const lines = [[d.department?.name, d.designation].filter(Boolean).join(' · ')];
    const detailed = doctors.length === 1 && !plan.topic;
    const fees = [
      t(`First visit ${taka(d.initialFee)}`, `প্রথম ভিজিট ${taka(d.initialFee)}`),
      ...(plan.topic === 'fees' || detailed ? [
        t(`Follow-up ${taka(d.followupFee)} (within ${d.followupWithinDays} days of an eligible visit)`, `ফলো-আপ ${taka(d.followupFee)} (যোগ্য ভিজিটের ${d.followupWithinDays} দিনের মধ্যে)`),
        t(`Report review ${taka(d.reportFee)} (within ${d.reportWithinDays} days of an eligible visit)`, `রিপোর্ট পর্যালোচনা ${taka(d.reportFee)} (যোগ্য ভিজিটের ${d.reportWithinDays} দিনের মধ্যে)`),
      ] : []),
    ];
    if (plan.topic === 'location') {
      lines.push(d.chamber
        ? [d.chamber.roomNumber, d.chamber.floor, d.chamber.building, d.chamber.address, d.chamber.contactNumber].filter(Boolean).join(' · ')
        : t('A public chamber location is unavailable.', 'চেম্বারের প্রকাশিত অবস্থান পাওয়া যায়নি।'));
    } else if (plan.topic === 'booking') {
      lines.push(
        d.bookingWindowHours == null
          ? t(`Online booking: at least ${d.bookingNoticeHours} hours and up to ${d.bookingAdvanceDays} days in advance.`, `অনলাইন বুকিং: কমপক্ষে ${d.bookingNoticeHours} ঘণ্টা ও সর্বোচ্চ ${d.bookingAdvanceDays} দিন আগে।`)
          : t(`Booking opens ${d.bookingWindowHours} hours before the visit.`, `ভিজিটের ${d.bookingWindowHours} ঘণ্টা আগে বুকিং শুরু হয়।`),
        d.paymentPolicy === 'within'
          ? d.bookingWindowHours == null
            ? t(`Payment is due within ${d.paymentDeadlineHours} hours of booking or by the visit start, whichever is earlier.`, `বুকিংয়ের ${d.paymentDeadlineHours} ঘণ্টার মধ্যে বা ভিজিট শুরুর আগে, যেটি আগে, পেমেন্ট করুন।`)
            : t(`Payment is due ${d.paymentDeadlineHours} hours before the visit.`, `ভিজিটের ${d.paymentDeadlineHours} ঘণ্টা আগে পেমেন্ট করতে হবে।`)
          : t('Payment is due on the consultation day.', 'পরামর্শের দিন পেমেন্ট করতে হবে।'),
      );
    } else if (plan.topic === 'cancellation') {
      const charge = d.cancelFeeMode === 'fixed' ? taka(d.cancelFeeValue) : `${Number(d.cancelFeeValue)}%`;
      lines.push(t(`Current cancellation deduction: ${charge}. Existing bookings use the terms recorded when booked.`, `বর্তমান বাতিল ফি: ${charge}। আগের বুকিংয়ে বুকিংয়ের সময়কার শর্ত প্রযোজ্য।`));
    } else if (plan.topic === 'payment') {
      lines.push(d.acceptedPaymentMethods.split(',').filter((method) => ['cash', 'online'].includes(method.trim()))
        .map((method) => paymentName(method.trim(), t)).join(' · '));
    } else {
      lines.push(...fees);
      if (plan.topic === 'profile' || detailed) {
        lines.push(d.qualifications.slice(0, 220), d.institute, ...(d.experienceYears ? [t(`${d.experienceYears} years of experience`, `${d.experienceYears} বছরের অভিজ্ঞতা`)] : []));
      }
      if (detailed) {
        if (d.chamber?.roomNumber) {
          lines.push([d.chamber.roomNumber, d.chamber.floor, d.chamber.building].filter(Boolean).join(' · '));
        }
        const methods = d.acceptedPaymentMethods.split(',').filter((method) => ['cash', 'online'].includes(method.trim()))
          .map((method) => paymentName(method.trim(), t)).join(' · ');
        if (methods) lines.push(t(`Payment: ${methods}`, `পেমেন্ট: ${methods}`));
      }
    }
    return { title: name, lines: lines.filter(Boolean), href: doctorLink(d.id), doctor: name };
  });
  let text = cards.length
    ? t('Here’s what I found in the current doctor directory.', 'বর্তমান চিকিৎসক তালিকায় যা পেয়েছি।')
    : t('I couldn’t find a matching doctor. Try a shorter name or another specialty.', 'মিল আছে এমন চিকিৎসক পাইনি। সংক্ষিপ্ত নাম বা অন্য বিভাগ দিয়ে চেষ্টা করুন।');
  if (!cards.length) {
    const activeDepts = await prisma.department.findMany({ where: publicDepartment, select: { name: true }, orderBy: { name: 'asc' }, take: 8 });
    if (activeDepts.length) {
      text += ' ' + t(
        `Available specialties include: ${activeDepts.map((d) => d.name).join(', ')}.`,
        `বর্তমান বিভাগগুলোর মধ্যে রয়েছে: ${activeDepts.map((d) => d.name).join(', ')}।`,
      );
    }
  }
  if (plan.urgent) {
    text = t(
      `If this is an emergency (such as severe chest pain or trouble breathing), please go to our 24/7 Emergency Wing or call ${env.hospitalPhone} immediately. `,
      `এটি যদি জরুরি অবস্থা হয় (যেমন তীব্র বুকে ব্যথা বা শ্বাসকষ্ট), অনুগ্রহ করে সাথে সাথে আমাদের ২৪/৭ জরুরি বিভাগে যান বা ${env.hospitalPhone} নম্বরে কল করুন। `,
    ) + text;
  }
  return {
    text,
    focus: doctors.length === 1 ? assistantDoctorName(doctors[0]).slice(0, 96) : doctors.length ? plan.query : undefined,
    cards, links: [{ href: '/doctors', label: t('Doctor directory', 'চিকিৎসক তালিকা') }],
  };
}

async function slotAnswer(plan: AssistantTool, t: Localize, signedIn: boolean): Promise<Answer> {
  const today = localTodayDate();
  const date = plan.date ? parseIsoDate(plan.date) : null;
  const time = plan.time ? parseTimeStr(plan.time) : null;
  if (plan.date && !date) return { text: t('Which date would you like to check?', 'কোন তারিখটি দেখতে চান?') };
  if (plan.time && !time) return { text: t('Which time would you like to check?', 'কোন সময়টি দেখতে চান?') };
  if (!plan.query && !date && !plan.gender) return { text: t('Which doctor or specialty would you like to book with?', 'কোন চিকিৎসক বা বিভাগে বুক করতে চান?'), links: [{ href: '/doctors', label: t('Browse doctors', 'চিকিৎসক দেখুন') }] };
  const doctors = await matchingDoctors(plan);
  const slots = await prisma.appointmentSlot.findMany({
    where: { doctorId: { in: doctors.map(({ id }) => id) }, isOpen: true, date: date || { gte: today }, ...(time ? { startTime: { lte: time }, endTime: { gt: time } } : {}) },
    include: {
      doctor: { include: { user: { select: { ...doctorNameFields, isActive: true } }, department: { select: { isActive: true } }, chamber: { select: { isActive: true, roomNumber: true } } } },
      ...slotBookingStats,
    },
    orderBy: [{ date: 'asc' }, { startTime: 'asc' }, { id: 'asc' }],
    take: 210,
  });
  const cards: Card[] = [];
  for (const slot of slots) {
    try { validateSlotForBooking(slot); } catch (error) {
      if (error instanceof HttpError) continue;
      throw error;
    }
    const { remaining, next } = sessionAvailability(slot, slot._count.appointments, slot.appointments);
    if (remaining === 0) continue;
    const id = String(slot.id);
    const name = assistantDoctorName(slot.doctor);
    cards.push({
      title: name, doctor: name,
      lines: [`${dateToIso(slot.date)} · ${timeTo12h(slot.startTime)}–${timeTo12h(slot.endTime)}`,
        ...(next ? [t(`Next available appointment: ${timeTo12h(next.consultationTime)}`, `পরবর্তী খালি অ্যাপয়েন্টমেন্ট: ${timeTo12h(next.consultationTime)}`)] : []),
        [slot.minutesPerPatient !== null && remaining !== null ? t(`${remaining} available`, `${remaining}টি খালি`) : '', slot.doctor.chamber?.roomNumber].filter(Boolean).join(' · ')].filter(Boolean),
      ...(signedIn ? { slot: id } : { href: `/login/patient?next=${encodeURIComponent(`/book/${id}`)}` }),
    });
    if (cards.length === 5) break;
  }
  let nextDateHint = '';
  if (!cards.length && date && doctors.length) {
    const upcoming = await prisma.appointmentSlot.findMany({
      where: { doctorId: { in: doctors.map(({ id }) => id) }, isOpen: true, date: { gte: today } },
      include: {
        doctor: { include: { user: { select: { ...doctorNameFields, isActive: true } }, department: { select: { isActive: true } }, chamber: { select: { isActive: true, roomNumber: true } } } },
        ...slotBookingStats,
      },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }, { id: 'asc' }],
      take: 30,
    });
    for (const slot of upcoming) {
      try { validateSlotForBooking(slot); } catch { continue; }
      const { remaining } = sessionAvailability(slot, slot._count.appointments, slot.appointments);
      if (remaining !== 0) {
        nextDateHint = ' ' + t(
          `The next available session is on ${dateToIso(slot.date)}.`,
          `পরবর্তী খালি সেশন রয়েছে ${dateToIso(slot.date)} তারিখে।`,
        );
        break;
      }
    }
  }
  return {
    text: cards.length
      ? t('These sessions are currently open for online booking. Choose a time to review the visit.', 'এই সেশনগুলো এখন অনলাইন বুকিংয়ের জন্য খোলা। বিস্তারিত দেখতে একটি সময় বেছে নিন।')
      : t('I found no open online slots for that search. Try another date or check the doctor’s schedule.', 'এই খোঁজে কোনো খালি অনলাইন স্লট পাইনি। অন্য তারিখ চেষ্টা করুন বা চিকিৎসকের সময়সূচি দেখুন।') + nextDateHint,
    focus: doctors.length === 1 ? assistantDoctorName(doctors[0]).slice(0, 96) : doctors.length ? plan.query : undefined,
    cards, links: [{ href: doctors.length === 1 ? doctorLink(doctors[0].id) : '/doctors', label: t('Check schedules', 'সময়সূচি দেখুন') }],
  };
}

const labels: Record<string, [string, string]> = {
  pending: ['Pending', 'অপেক্ষমাণ'], confirmed: ['Confirmed', 'নিশ্চিত'], completed: ['Completed', 'সম্পন্ন'],
  cancelled: ['Cancelled', 'বাতিল'], expired: ['Expired', 'মেয়াদ শেষ'], no_show: ['Not attended', 'অনুপস্থিত'],
  unpaid: ['Unpaid', 'অপরিশোধিত'], paid: ['Paid', 'পরিশোধিত'], refunded: ['Refunded', 'ফেরত দেওয়া হয়েছে'],
  refund_pending: ['Refund pending', 'ফেরতের অপেক্ষায়'], partially_refunded: ['Partially refunded', 'আংশিক ফেরত'],
  approved: ['Approved', 'অনুমোদিত'], processing: ['Processing', 'প্রক্রিয়াধীন'], rejected: ['Rejected', 'প্রত্যাখ্যাত'],
  submitted: ['Submitted', 'জমা হয়েছে'], reviewing: ['Under review', 'পর্যালোচনাধীন'], resolved: ['Resolved', 'নিষ্পত্তি হয়েছে'],
};
const status = (value: string, t: Localize) => labels[value] ? t(...labels[value]) : value.replaceAll('_', ' ');

async function patientAnswer(plan: AssistantTool, user: User | undefined, t: Localize): Promise<Answer> {
  if (!user) return { text: t('Sign in to see your own bookings, payments and support updates.', 'নিজের বুকিং, পেমেন্ট ও সহায়তার আপডেট দেখতে লগইন করুন।'), links: [{ href: '/login/patient', label: t('Patient sign in', 'রোগীর লগইন') }] };
  const supportLink = { href: '/complaints', label: t('Patient support', 'রোগী সহায়তা') };
  if (plan.tool === 'support') {
    const reference = plan.query?.trim().toUpperCase();
    const items = await prisma.complaint.findMany({
      where: { patientId: user.id, ...(reference ? { ticketCode: reference } : {}) },
      select: { id: true, ticketCode: true, status: true },
      orderBy: { updatedAt: 'desc' }, take: 5,
    });
    return {
      text: items.length ? t('Your support tickets.', 'আপনার সহায়তা টিকিট।') : t('No matching tickets were found in your account.', 'আপনার অ্যাকাউন্টে মিলে এমন টিকিট পাওয়া যায়নি।'),
      cards: items.map((item) => ({ title: item.ticketCode || t('Support ticket', 'সহায়তা টিকিট'), lines: [status(item.status, t)], href: `/complaints/${item.id}` })),
      links: [supportLink],
    };
  }
  if (!user.isActive) return { text: t('Your account currently has access to patient support.', 'আপনার অ্যাকাউন্টে বর্তমানে রোগী সহায়তা ব্যবহার করা যায়।'), links: [supportLink] };
  const reference = plan.query?.trim().toUpperCase();
  const recent = plan.tool === 'request_change' || plan.view === 'upcoming';
  const where: Prisma.AppointmentWhereInput = {
    patientId: user.id,
    ...(reference ? { reference } : {}),
    ...(plan.tool === 'refunds' ? { refund: { isNot: null } } : {}),
    ...(plan.view === 'unpaid' ? { paymentStatus: 'unpaid', status: { in: ['pending', 'confirmed'] } } : {}),
    ...(recent && !reference ? { status: { in: ['pending', 'confirmed'] }, slot: { date: { gte: localTodayDate() } } } : {}),
    ...(plan.view === 'history' && !reference ? { status: { in: ['completed', 'cancelled', 'expired', 'no_show'] } } : {}),
  };
  const items = await prisma.appointment.findMany({
    where, take: 5,
    orderBy: [{ slot: { date: recent ? 'asc' : 'desc' } }, { slot: { startTime: recent ? 'asc' : 'desc' } }],
    select: {
      id: true, reference: true, status: true, paymentStatus: true, fee: true, serialNumber: true, paymentDueAt: true, consultationTime: true,
      refund: { select: { status: true, amount: true } },
      slot: { select: { date: true, startTime: true, doctor: { select: { titlePrefix: true, user: { select: doctorNameFields } } } } },
    },
  });
  const request = plan.tool === 'request_change';
  return {
    text: request
      ? t('Choose an upcoming appointment to request a cancellation or reschedule. Hospital staff will review your request.', 'বাতিল বা সময় পরিবর্তনের অনুরোধ করতে আসন্ন অ্যাপয়েন্টমেন্ট বেছে নিন। হাসপাতালের কর্মীরা অনুরোধটি পর্যালোচনা করবেন।')
      : items.length ? t('Here are the matching records from your account.', 'আপনার অ্যাকাউন্টে পাওয়া তথ্য।')
        : t('I found no matching records in your account.', 'আপনার অ্যাকাউন্টে মিল আছে এমন তথ্য পাইনি।'),
    cards: items.map((item) => ({
      title: `${item.reference} · ${assistantDoctorName(item.slot.doctor)}`, href: `/appointments/${item.reference}`,
      ...(request && ['pending', 'confirmed'].includes(item.status) && appointmentStart(item) > new Date()
        ? { request: { id: String(item.id), category: plan.topic === 'reschedule' ? 'reschedule' : 'cancel_appointment' } as const } : {}),
      lines: [
        `${dateToIso(item.slot.date)} · ${timeTo12h(item.consultationTime ?? item.slot.startTime)} · ${status(item.status, t)}`,
        t(`Queue ${item.serialNumber} · ${status(item.paymentStatus, t)} · ${taka(item.fee)}`, `সিরিয়াল ${item.serialNumber} · ${status(item.paymentStatus, t)} · ${taka(item.fee)}`),
        ...(item.refund ? [t(`Refund: ${taka(item.refund.amount)} · ${status(item.refund.status, t)}`, `ফেরত: ${taka(item.refund.amount)} · ${status(item.refund.status, t)}`)] : []),
        ...(item.paymentDueAt && item.paymentStatus === 'unpaid' && item.status === 'pending' ? [
          t('Payment deadline', 'পেমেন্টের শেষ সময়') + ' · ' + new Intl.DateTimeFormat('en-GB', { timeZone: env.timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(item.paymentDueAt),
        ] : []),
      ],
    })),
    links: [plan.tool === 'payments'
      ? { href: '/payments', label: t('Payments', 'পেমেন্ট') }
      : { href: '/appointments', label: t('My appointments', 'আমার অ্যাপয়েন্টমেন্ট') }],
  };
}

export async function runAssistantLookup(plan: AssistantTool, language: 'en' | 'bn', user?: User): Promise<Answer> {
  const t = localize(language);
  const contact = { href: '/contact', label: t('Hours and contact', 'সময় ও যোগাযোগ') };
  switch (plan.tool) {
    case 'hospital': {
      const byTopic: Partial<Record<NonNullable<AssistantTool['topic']>, HospitalFact[]>> = {
        contact: ['hotline', 'address'], location: ['address'], hours: ['hours'], services: ['services'],
        count: ['doctor_count', 'department_count'],
      };
      const facts = new Set(plan.facts ?? (plan.topic ? byTopic[plan.topic] : []));
      if (!facts.size) return clarifyAnswer(t);
      const [departmentIds, departments, staff, receptionists] = await Promise.all([
        facts.has('doctor_count') && plan.query ? matchingDepartmentIds(plan.query, publicDepartment) : undefined,
        facts.has('department_count') ? prisma.department.count({ where: publicDepartment }) : undefined,
        facts.has('staff_count') ? prisma.user.count({ where: activeStaff }) : undefined,
        facts.has('receptionist_count') ? prisma.user.count({ where: { isActive: true, role: 'receptionist' } }) : undefined,
      ]);
      const doctors = facts.has('doctor_count') && (!plan.query || departmentIds?.length)
        ? await prisma.doctorProfile.count({
          where: departmentIds ? { AND: [publicDoctor, { departmentId: { in: departmentIds } }] } : publicDoctor,
        })
        : undefined;
      const details: string[] = [];
      if (facts.has('address')) details.push(t(`${env.hospitalName} is located at ${env.hospitalAddress}.`, `${env.hospitalName}-এর ঠিকানা ${env.hospitalAddress}।`));
      if (facts.has('hotline')) details.push(t(`The 24/7 hotline is ${env.hospitalPhone}.`, `২৪/৭ হটলাইন ${env.hospitalPhone}।`));
      if (facts.has('hours')) details.push(t('Outpatient clinics are open daily from 8:00 AM to 10:00 PM. The emergency wing is open 24/7. Individual doctors have their own schedules.', 'বহির্বিভাগ প্রতিদিন সকাল ৮টা থেকে রাত ১০টা পর্যন্ত খোলা। জরুরি বিভাগ ২৪/৭ খোলা। চিকিৎসকদের সময়সূচি আলাদা।'));
      if (facts.has('services')) details.push(t(`${env.hospitalName} offers outpatient specialist consultations, diagnostics and 24/7 emergency care.`, `${env.hospitalName}-এ বিশেষজ্ঞ বহির্বিভাগ, ডায়াগনস্টিক সেবা ও ২৪/৭ জরুরি বিভাগ রয়েছে।`));
      if (departments !== undefined) details.push(t(`The public directory lists ${quantity(departments, 'department')}.`, `প্রকাশিত তালিকায় ${departments}টি বিভাগ রয়েছে।`));
      if (doctors !== undefined) {
        details.push(plan.query
          ? t(`The public directory lists ${quantity(doctors, 'doctor')} in that specialty.`, `প্রকাশিত তালিকায় ওই বিভাগে ${doctors} জন চিকিৎসক রয়েছেন।`)
          : t(`The public directory lists ${quantity(doctors, 'doctor')}.`, `প্রকাশিত তালিকায় ${doctors} জন চিকিৎসক রয়েছেন।`));
      } else if (facts.has('doctor_count')) {
        details.push(t('Which specialty would you like me to check?', 'কোন বিভাগের চিকিৎসকের সংখ্যা জানতে চান?'));
      }
      if (staff !== undefined) details.push(t(`The staff directory has ${quantity(staff, 'active account')} across doctors, receptionists, and administrators.`, `চিকিৎসক, রিসেপশনিস্ট ও প্রশাসক মিলিয়ে ${staff}টি সক্রিয় কর্মী অ্যাকাউন্ট আছে।`));
      if (receptionists !== undefined) details.push(t(`The staff directory has ${quantity(receptionists, 'active receptionist')}.`, `কর্মী তালিকায় ${receptionists} জন সক্রিয় রিসেপশনিস্ট আছেন।`));
      return { text: details.join(' '), links: [
        ...(facts.has('services') ? [{ href: '/about', label: t('About the hospital', 'হাসপাতাল সম্পর্কে') }] : []),
        ...(facts.has('address') || facts.has('hotline') || facts.has('hours') ? [contact] : []),
        ...(facts.has('department_count') ? [{ href: '/specialties', label: t('Browse departments', 'বিভাগগুলো দেখুন') }] : []),
        ...(facts.has('doctor_count') ? [{ href: '/doctors', label: t('Doctor directory', 'চিকিৎসক তালিকা') }] : []),
      ] };
    }
    case 'departments': {
      const departmentIds = plan.query ? await matchingDepartmentIds(plan.query, publicDepartment) : undefined;
      const departments = await prisma.department.findMany({
        where: { ...publicDepartment, ...(departmentIds ? { id: { in: departmentIds } } : {}) },
        select: { id: true, name: true, description: true, _count: { select: { doctors: { where: publicDoctor } } } },
        orderBy: { name: 'asc' }, take: 20,
      });
      return { text: departments.length ? t('Specialties in the current directory.', 'বর্তমান তালিকার বিশেষজ্ঞ বিভাগগুলো।') : t('I couldn’t find a matching department in the public directory.', 'প্রকাশিত তালিকায় মিল আছে এমন বিভাগ পাইনি।'),
        cards: departments.map((item) => ({
          title: item.name,
          lines: [
            t(`${quantity(item._count.doctors, 'specialist')} available`, `${item._count.doctors} জন বিশেষজ্ঞ`),
            item.description.slice(0, 180),
          ].filter(Boolean),
          href: `/doctors?department=${item.id}`,
        })),
        links: [{ href: '/specialties', label: t('All specialties', 'সব বিভাগ') }],
      };
    }
    case 'policy': {
      if (plan.query) return doctorAnswer({ ...plan, tool: 'doctors' }, t);
      const policyMap: Record<string, [string, string, { href: string; label: string }[]]> = {
        payment: [
          'Doctors set which payment methods they accept (Reception counter or Online) and when payment is due. Unpaid reservations with a deadline can expire. Check the booking or doctor profile for its terms.',
          'চিকিৎসক পেমেন্ট পদ্ধতি (রিসেপশন কাউন্টার বা অনলাইন) এবং সময়সীমা নির্ধারণ করেন। নির্ধারিত সময়ে পেমেন্ট না হলে বুকিংয়ের মেয়াদ শেষ হতে পারে। বুকিং বা চিকিৎসকের প্রোফাইলে শর্ত দেখুন।',
          [{ href: '/policy', label: t('Hospital policies', 'হাসপাতালের নীতিমালা') }, { href: '/payments', label: t('Payments', 'পেমেন্ট') }],
        ],
        cancellation: [
          'You can submit a cancellation or reschedule request from the appointment page for staff review before your visit. Refunds depend on payment, who initiated cancellation, and the booking’s recorded cancellation terms.',
          'ভিজিটের আগে অ্যাপয়েন্টমেন্ট পেজ থেকে কর্মীদের পর্যালোচনার জন্য বাতিল বা সময় পরিবর্তনের অনুরোধ পাঠানো যায়। পেমেন্ট, কে বাতিল করেছেন এবং বুকিংয়ের সময়ের শর্ত অনুযায়ী ফেরতের পরিমাণ নির্ধারিত হয়।',
          [{ href: '/policy', label: t('Hospital policies', 'হাসপাতালের নীতিমালা') }, { href: '/appointments', label: t('My appointments', 'আমার অ্যাপয়েন্টমেন্ট') }],
        ],
        reschedule: [
          'You can submit a reschedule request from the appointment page for staff review before your visit. Staff will review and assign a new consultation session if available.',
          'ভিজিটের আগে অ্যাপয়েন্টমেন্ট পেজ থেকে সময় পরিবর্তনের অনুরোধ পাঠানো যায়। কর্মীরা পর্যালোচনা করে খালি সেশন অনুযায়ী নতুন সময় নির্ধারণ করবেন।',
          [{ href: '/policy', label: t('Hospital policies', 'হাসপাতালের নীতিমালা') }, { href: '/appointments', label: t('My appointments', 'আমার অ্যাপয়েন্টমেন্ট') }],
        ],
        visit_types: [
          'Green Hospital supports three visit types: First visit (new consultation), Follow-up (discounted return visit within a doctor’s follow-up window), and Report review (reviewing test reports within the doctor’s report window).',
          'গ্রিন হাসপাতালে তিন ধরনের ভিজিট রয়েছে: প্রথম ভিজিট (নতুন পরামর্শ), ফলো-আপ (নির্ধারিত সময়ের মধ্যে পরবর্তী পরামর্শ), এবং রিপোর্ট পর্যালোচনা (নির্ধারিত সময়ের মধ্যে পরীক্ষার রিপোর্ট দেখানো)।',
          [{ href: '/doctors', label: t('Browse doctors', 'চিকিৎসক দেখুন') }, { href: '/policy', label: t('Hospital policies', 'হাসপাতালের নীতিমালা') }],
        ],
        register: [
          'You can create a patient account in seconds from the Patient Registration page using your name, phone number, and password. Once signed in, you can book online, view serials, pay, and track requests.',
          'রোগী নিবন্ধন পেজ থেকে নাম, ফোন নম্বর ও পাসওয়ার্ড দিয়ে সহজেই অ্যাকাউন্ট খুলতে পারবেন। লগইন করার পর অনলাইন বুকিং, সিরিয়াল দেখা, পেমেন্ট ও অনুরোধ ট্র্যাক করতে পারবেন।',
          [{ href: '/register', label: t('Patient registration', 'রোগী নিবন্ধন') }, { href: '/login/patient', label: t('Patient sign in', 'রোগীর লগইন') }],
        ],
        walk_in: [
          'Yes, you can visit the hospital reception counter for walk-in registration during outpatient hours (8:00 AM – 10:00 PM), subject to doctor session capacity. Booking online in advance guarantees your serial.',
          'হ্যাঁ, বহির্বিভাগের সময় (সকাল ৮টা – রাত ১০টা) রিসেপশন কাউন্টার থেকে ওয়াক-ইন রেজিস্ট্রেশন করা যায়, তবে সেশনের আসন খালি থাকা সাপেক্ষে। আগে থেকে অনলাইনে বুক করলে সিরিয়াল নিশ্চিত থাকে।',
          [{ href: '/doctors', label: t('Book online', 'অনলাইনে বুক করুন') }, contact],
        ],
        queue: [
          'Each confirmed or reserved booking receives a serial number and an estimated consultation time within the doctor’s session. You can view your serial and live appointment status anytime on your Appointments page.',
          'প্রতিটি বুকিংয়ে একটি সিরিয়াল নম্বর এবং চিকিৎসকের সেশনের মধ্যে আনুমানিক পরামর্শের সময় দেওয়া হয়। অ্যাপয়েন্টমেন্ট পেজে যেকোনো সময় আপনার সিরিয়াল ও অবস্থা দেখতে পারবেন।',
          [{ href: '/appointments', label: t('My appointments', 'আমার অ্যাপয়েন্টমেন্ট') }],
        ],
        support_guide: [
          'Signed-in patients can submit a support ticket or complaint directly from the Support page, or request a cancellation/reschedule from an upcoming appointment.',
          'লগইন করা রোগীরা সরাসরি সহায়তা পেজ থেকে অভিযোগ বা সহায়তার টিকিট জমা দিতে পারেন, অথবা আসন্ন অ্যাপয়েন্টমেন্ট থেকে বাতিল/সময় পরিবর্তনের অনুরোধ করতে পারেন।',
          [{ href: '/complaints/new', label: t('Submit a request', 'অনুরোধ জমা দিন') }, { href: '/complaints', label: t('Patient support', 'রোগী সহায়তা') }],
        ],
        prepare_visit: [
          'For your appointment, please bring your booking reference or serial number, any previous prescriptions or test reports, and arrive about 15 minutes before your consultation time.',
          'আপনার অ্যাপয়েন্টমেন্টের জন্য বুকিং রেফারেন্স বা সিরিয়াল নম্বর, আগের প্রেসক্রিপশন বা পরীক্ষার রিপোর্ট সাথে আনুন এবং পরামর্শের সময়ের প্রায় ১৫ মিনিট আগে উপস্থিত থাকুন।',
          [{ href: '/appointments', label: t('My appointments', 'আমার অ্যাপয়েন্টমেন্ট') }, contact],
        ],
      };
      const entry = plan.topic ? policyMap[plan.topic] : undefined;
      if (entry) return { text: t(entry[0], entry[1]), links: entry[2] };
      return {
        text: t('Select a doctor and an open consultation time. Fees, booking windows and follow-up eligibility vary by doctor. You can review the details before reserving a place.', 'একজন চিকিৎসক ও খালি সেশন বেছে নিন। ফি, বুকিংয়ের সময়সীমা ও ফলো-আপের যোগ্যতা চিকিৎসকভেদে ভিন্ন। নিশ্চিত করার আগে বিস্তারিত দেখুন।'),
        links: [{ href: '/policy', label: t('Hospital policies', 'হাসপাতালের নীতিমালা') }],
      };
    }
    case 'capabilities': return {
      text: t(
        'I am the Green Hospital Assistant. I can help you find doctors by specialty, name, or symptoms, check consultation fees and chamber locations, view live available slots and book appointments, explain hospital hours and policies, and check your own appointments, payments, refunds, or support tickets.',
        'আমি গ্রিন হাসপাতাল সহকারী। আমি বিভাগ, নাম বা উপসর্গ অনুযায়ী চিকিৎসক খুঁজতে, ভিজিট ফি ও চেম্বার জানতে, খালি স্লট দেখে অ্যাপয়েন্টমেন্ট বুক করতে, হাসপাতালের সময় ও নীতিমালা জানাতে এবং আপনার নিজের অ্যাপয়েন্টমেন্ট, পেমেন্ট, ফেরত ও সহায়তা টিকিট দেখতে সাহায্য করতে পারি।',
      ),
      links: [{ href: '/doctors', label: t('Doctor directory', 'চিকিৎসক তালিকা') }, { href: '/specialties', label: t('Specialties', 'বিভাগসমূহ') }, contact],
    };
    case 'smalltalk': {
      if (plan.reply) {
        return {
          text: plan.reply,
          links: [{ href: '/doctors', label: t('Find a doctor', 'চিকিৎসক খুঁজুন') }, { href: '/specialties', label: t('Specialties', 'বিভাগসমূহ') }],
        };
      }
      if (plan.topic === 'how_are_you') {
        return {
          text: t(
            'I am doing great and ready to help! What can I assist you with today — finding a doctor, checking fees or slots, or hospital info?',
            'আমি ভালো আছি এবং সাহায্য করতে প্রস্তুত! আজ আপনাকে কীভাবে সাহায্য করতে পারি — চিকিৎসক খোঁজা, ফি বা স্লট দেখা, নাকি হাসপাতালের তথ্য?',
          ),
          links: [{ href: '/doctors', label: t('Find a doctor', 'চিকিৎসক খুঁজুন') }, { href: '/specialties', label: t('Specialties', 'বিভাগসমূহ') }],
        };
      }
      if (plan.topic === 'first_time') {
        return {
          text: t(
            'Welcome to Green Hospital! As a new patient, you can browse our specialties and doctors, create a free account to book online, and bring your previous reports or prescriptions on your visit day.',
            'গ্রিন হাসপাতালে স্বাগতম! নতুন রোগী হিসেবে আপনি আমাদের বিভাগ ও চিকিৎসক দেখে অ্যাকাউন্ট খুলে অনলাইনে বুক করতে পারেন এবং ভিজিটের দিন আগের রিপোর্ট বা প্রেসক্রিপশন সাথে আনতে পারেন।',
          ),
          links: [{ href: '/register', label: t('Create patient account', 'রোগী অ্যাকাউন্ট খুলুন') }, { href: '/doctors', label: t('Browse doctors', 'চিকিৎসক দেখুন') }],
        };
      }
      return {
        text: t(
          'Glad that helped! Let me know anytime if you want to check a doctor, book a visit, or look up your appointment.',
          'জেনে ভালো লাগল! যেকোনো সময় চিকিৎসক খোঁজা, ভিজিট বুক করা বা অ্যাপয়েন্টমেন্ট দেখার জন্য জানাতে পারেন।',
        ),
      };
    }
    case 'doctors': return doctorAnswer(plan, t);
    case 'find_doctor': return {
      text: t('Which specialty or doctor are you looking for?', 'আপনি কোন বিভাগের বিশেষজ্ঞ বা কোন চিকিৎসককে খুঁজছেন?'),
      links: [{ href: '/doctors', label: t('Browse doctors', 'চিকিৎসকের তালিকা') }],
    };
    case 'slots': return slotAnswer(plan, t, Boolean(user?.isActive));
    case 'appointments': case 'payments': case 'refunds': case 'support': case 'request_change': return patientAnswer(plan, user, t);
    case 'medical': return {
      text: t('I can help find a department or arrange a visit. Please ask a licensed clinician about symptoms, test results, or medication. If you need urgent help, contact the emergency department.', 'বিভাগ খুঁজতে বা ভিজিট বুক করতে সাহায্য করতে পারি। উপসর্গ, পরীক্ষার ফল বা ওষুধ নিয়ে নিবন্ধিত চিকিৎসকের পরামর্শ নিন। জরুরি সহায়তার জন্য জরুরি বিভাগে যোগাযোগ করুন।'),
      links: [contact, { href: '/doctors', label: t('Find a doctor', 'চিকিৎসক খুঁজুন') }],
    };
    case 'greeting': return { text: t('Hello. How can I help you today?', 'স্বাগতম। আজ আপনাকে কীভাবে সাহায্য করতে পারি?') };
    case 'farewell': return { text: t('Goodbye. Take care.', 'বিদায়। ভালো থাকবেন।') };
    case 'thanks': return { text: t('You’re welcome.', 'আপনাকে স্বাগতম।') };
    case 'clarify': return clarifyAnswer(t);
    default: return {
      text: plan.reply || t(
        'I don’t have verified hospital data for that specific question yet. I can help you find a doctor (by specialty, name, fee, or symptoms), check open slots, explain hospital policies, or check your appointments and payments.',
        'এই নির্দিষ্ট প্রশ্নের জন্য আমার কাছে যাচাইকৃত হাসপাতালের তথ্য নেই। তবে আমি বিভাগ, নাম, ফি বা উপসর্গ অনুযায়ী চিকিৎসক খুঁজতে, খালি স্লট দেখতে, নীতিমালা জানাতে বা আপনার অ্যাপয়েন্টমেন্ট ও পেমেন্ট দেখাতে সাহায্য করতে পারি।',
      ),
      links: [
        { href: '/doctors', label: t('Doctor directory', 'চিকিৎসক তালিকা') },
        { href: '/specialties', label: t('Specialties', 'বিভাগসমূহ') },
        { href: '/policy', label: t('Hospital policies', 'হাসপাতালের নীতিমালা') },
        contact,
      ],
    };
  }
}

function clarifyAnswer(t: Localize): Answer {
  return { text: t('What would you like me to check? You can ask about a department, a doctor, an appointment, or hospital information.', 'আপনি কী জানতে চান? বিভাগ, চিকিৎসক, অ্যাপয়েন্টমেন্ট বা হাসপাতালের তথ্য সম্পর্কে জানতে পারেন।') };
}
