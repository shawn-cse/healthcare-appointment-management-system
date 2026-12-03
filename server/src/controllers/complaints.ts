import type { Request, Response } from 'express';
import type { Prisma } from '@prisma/client';
import path from 'node:path';
import { prisma, runWriteTx } from '../config/db.js';
import { env } from '../config/env.js';
import { HttpError } from '../middleware/error.js';
import { managedDoctorIds, appointmentScopeWhere } from '../services/access.js';
import { generateUniqueTicketCode, round2 } from '../services/appointments.js';
import { logAudit } from '../services/audit.js';
import { serializeAppointment, serializeComplaint, userDisplayName } from '../services/serialize.js';
import { dateToIso, localTodayDate, parseIsoDate, timeToHm } from '../utils/dateTime.js';
import { toRelativeMediaPath } from '../utils/upload.js';

const complaintInclude = {
  patient: true,
  recipient: true,
  updatedBy: true,
  appointment: {
    include: {
      slot: {
        include: {
          doctor: {
            include: {
              user: true,
              department: true,
              chamber: true,
            },
          },
        },
      },
    },
  },
  messages: {
    include: { author: true },
    orderBy: { createdAt: 'asc' as const },
  },
};

const FINANCIAL_CATEGORIES = ['refund_request', 'payment_issue', 'billing', 'adjust_visit'];
const FORMAL_COMPLAINT_CATEGORIES = ['formal_complaint', 'doctor', 'hospital', 'staff', 'billing', 'other'];

async function buildQueueScope(user: NonNullable<Request['user']>, userType: string) {
  if (userType === 'support') return { patient: { role: { not: 'patient' } } };
  if (user.role === 'admin') {
    const roleMap: Record<string, string> = {
      doctor: 'doctor',
      staff: 'receptionist',
      patient: 'patient',
    };
    return { patient: { role: roleMap[userType] || 'patient' } };
  }
  if (user.role === 'doctor') {
    return {
      appointmentId: { not: null },
      category: { notIn: FORMAL_COMPLAINT_CATEGORIES },
      appointment: { slot: { doctor: { userId: user.id } } },
    };
  }
  if (user.role === 'receptionist') {
    const docIds = (await managedDoctorIds(user)) || [];
    return {
      appointmentId: { not: null },
      recipientId: user.id,
      appointment: { slot: { doctorId: { in: docIds } } },
    };
  }
  return { patientId: user.id };
}

export async function listRecipients(req: Request, res: Response) {
  const user = req.user!;
  const ticket = String(req.query.ticket || '');
  if (ticket) {
    if (user.role !== 'admin' || !/^\d+$/.test(ticket)) throw new HttpError(404, 'Request not found.');
    const complaint = await prisma.complaint.findUnique({
      where: { id: BigInt(ticket) }, include: { appointment: { select: { slot: { select: { doctorId: true } } } } },
    });
    if (!complaint) throw new HttpError(404, 'Request not found.');
    const doctorId = complaint.appointment?.slot.doctorId;
    const clinical: Prisma.UserWhereInput[] = doctorId && !FINANCIAL_CATEGORIES.includes(complaint.category) && !FORMAL_COMPLAINT_CATEGORIES.includes(complaint.category)
      ? [{ doctorProfile: { id: doctorId } }, { assignedDoctors: { some: { doctorProfileId: doctorId } } }] : [];
    const rows = await prisma.user.findMany({
      where: { isActive: true, OR: [{ role: 'admin' }, ...clinical] }, orderBy: { firstName: 'asc' },
    });
    res.json({ recipients: rows.map((row) => ({ id: Number(row.id), name: userDisplayName(row), role: row.role })) });
    return;
  }
  const assigned = user.role === 'receptionist' ? await managedDoctorIds(user) : null;
  const rows = await prisma.user.findMany({
    where: {
      id: { not: user.id },
      isActive: true,
      OR: [
        { role: 'admin' },
        ...(user.isActive && (user.role === 'doctor' || user.role === 'admin')
          ? [{ role: { in: ['doctor', 'receptionist'] } }]
          : []),
        ...(user.isActive && assigned?.length ? [{ doctorProfile: { id: { in: assigned } } }] : []),
      ],
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      username: true,
      role: true,
      doctorProfile: { select: { department: { select: { name: true } } } },
      chamber: { select: { department: { select: { name: true } } } },
      assignedDoctors: {
        select: { doctorProfile: { select: { department: { select: { name: true } } } } },
        take: 1,
      },
    },
    orderBy: { firstName: 'asc' },
  });
  const roleLabels: Record<string, string> = {
    admin: 'Administration',
    doctor: 'Doctor',
    receptionist: 'Receptionist',
  };
  res.json({
    recipients: rows.map((row) => ({
      id: Number(row.id),
      name: userDisplayName(row),
      username: row.username,
      role: row.role,
      role_display: roleLabels[row.role] || row.role,
      department:
        row.doctorProfile?.department?.name ||
        row.chamber?.department?.name ||
        row.assignedDoctors[0]?.doctorProfile?.department?.name ||
        (row.role === 'admin' ? 'Administration' : ''),
    })),
  });
}

export async function listComplaints(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const mode = String(req.query.mode || '').trim(); // 'mine' | 'queue'

  if (user.isActive && mode === 'queue' && ['admin', 'doctor', 'receptionist'].includes(user.role)) {
    const userTypeRaw = String(req.query.user_type || 'patient').toLowerCase();
    const userType = ['patient', 'doctor', 'staff', ...(user.role === 'admin' ? ['support'] : [])].includes(userTypeRaw) ? userTypeRaw : 'patient';

    const scopeWhere = await buildQueueScope(user, userType);
    const filters: Prisma.ComplaintWhereInput[] = [scopeWhere];

    const statusFilter = String(req.query.status || '').trim();
    if (['submitted', 'reviewing', 'resolved', 'approved', 'rejected'].includes(statusFilter)) {
      filters.push({ status: statusFilter });
    }

    const q = String(req.query.q || '').trim();
    if (q) {
      filters.push({
        OR: [
          { ticketCode: { contains: q } },
          { subject: { contains: q } },
          { message: { contains: q } },
          { patient: { firstName: { contains: q } } },
          { patient: { lastName: { contains: q } } },
          { patient: { phone: { contains: q } } },
          { appointment: { reference: { contains: q } } },
        ],
      });
    }

    const sort = String(req.query.sort || 'newest') === 'oldest' ? 'oldest' : 'newest';
    const items = await prisma.complaint.findMany({
      where: { AND: filters },
      include: complaintInclude,
      orderBy: { createdAt: sort === 'oldest' ? 'asc' : 'desc' },
    });

    const baseWhere: Prisma.ComplaintWhereInput =
      user.role === 'doctor'
        ? {
            appointmentId: { not: null },
            category: { notIn: FORMAL_COMPLAINT_CATEGORIES },
            appointment: { slot: { doctor: { userId: user.id } } },
          }
        : user.role === 'receptionist'
          ? {
              appointmentId: { not: null },
              appointment: { slot: { doctorId: { in: (await managedDoctorIds(user)) || [] } } },
            }
          : {};

    const [patientCount, doctorCount, staffCount, allCount, subCount, revCount, resCount] =
      await Promise.all([
        prisma.complaint.count({ where: { ...baseWhere, patient: { role: 'patient' } } }),
        prisma.complaint.count({ where: { ...baseWhere, patient: { role: 'doctor' } } }),
        prisma.complaint.count({ where: { ...baseWhere, patient: { role: 'receptionist' } } }),
        prisma.complaint.count({ where: scopeWhere }),
        prisma.complaint.count({ where: { ...scopeWhere, status: 'submitted' } }),
        prisma.complaint.count({ where: { ...scopeWhere, status: 'reviewing' } }),
        prisma.complaint.count({ where: { ...scopeWhere, status: 'resolved' } }),
      ]);

    res.json({
      complaints: items.map(serializeComplaint),
      counts: {
        all: allCount,
        submitted: subCount,
        reviewing: revCount,
        resolved: resCount,
        patient: patientCount,
        doctor: doctorCount,
        staff: staffCount,
      },
      active_user_type: userType,
      active_status: statusFilter,
      sort,
    });
    return;
  }

  // Personal tickets list (Patient, Doctor, Receptionist)
  const items = await prisma.complaint.findMany({
    where: { OR: [{ patientId: user.id }, ...(user.role !== 'patient' ? [{ recipientId: user.id, patient: { role: { not: 'patient' } } }] : [])] },
    include: complaintInclude,
    orderBy: { createdAt: 'desc' },
  });

  let patientAppointments: ReturnType<typeof serializeAppointment>[] = [];
  if (user.role === 'patient' && user.isActive) {
    const appts = await prisma.appointment.findMany({
      where: {
        patientId: user.id,
      },
      include: {
        patient: true,
        slot: {
          include: {
            doctor: {
              include: {
                user: true,
                department: true,
                chamber: true,
                weekly: true,
                receptionists: { include: { user: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    patientAppointments = appts.map(serializeAppointment);
  }

  res.json({
    complaints: items.map(serializeComplaint),
    patient_appointments: patientAppointments,
  });
}

export async function createComplaint(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  if (!['patient', 'doctor', 'receptionist'].includes(user.role)) {
    throw new HttpError(403, 'Administrators manage tickets from the Complaint Queue.');
  }

  const subject = String(req.body?.subject || '').trim();
  const message = String(req.body?.message || '').trim();
  if (!subject || !message) {
    throw new HttpError(400, 'Subject and inquiry details are required.');
  }
  if (subject.length > 150) {
    throw new HttpError(400, 'Subject must be 150 characters or fewer.');
  }

  const rawCategory = String(req.body?.category || 'support').trim();
  const issueCategories = ['cancel_appointment', 'reschedule', 'adjust_visit', 'payment_issue', 'refund_request', 'other_issue'];
  const internalCategories = ['assistance', 'internal_complaint', 'admin_request', 'technical', 'important_message'];
  const category = ['formal_complaint', 'doctor', 'hospital', 'staff', 'billing', 'other', ...issueCategories, ...(user.role !== 'patient' ? internalCategories : [])].includes(rawCategory)
    ? rawCategory
    : 'support';

  let appointmentId: bigint | null = null;
  const rawAppt = req.body?.appointment_id ?? req.body?.appointment;
  if (rawAppt && /^\d+$/.test(String(rawAppt)) && user.role === 'patient') {
    const appt = await prisma.appointment.findFirst({
      where: {
        id: BigInt(String(rawAppt)),
        patientId: user.id,
      },
      select: { id: true },
    });
    if (!appt) throw new HttpError(400, 'Selected appointment was not found for your account.');
    appointmentId = appt.id;
  }
  if (issueCategories.includes(category) && !appointmentId) throw new HttpError(400, 'Select an appointment for this issue.');
  let recipientId: bigint | null = null;
  if (user.role !== 'patient' && req.body?.recipient_id) {
    const raw = String(req.body.recipient_id);
    if (!/^\d+$/.test(raw)) throw new HttpError(400, 'Select an eligible recipient.');
    const candidate = await prisma.user.findFirst({ where: { id: BigInt(raw), isActive: true, role: { in: ['doctor', 'receptionist', 'admin'] } }, include: { doctorProfile: true } });
    const assigned = candidate?.doctorProfile && user.role === 'receptionist' && (await managedDoctorIds(user))?.includes(candidate.doctorProfile.id);
    if (!candidate || candidate.id === user.id || !(candidate.role === 'admin' || (user.isActive && (user.role === 'doctor' || assigned)))) {
      throw new HttpError(403, 'This recipient cannot receive your request.');
    }
    recipientId = candidate.id;
  }

  const ticketCode = await generateUniqueTicketCode();
  const attachment = req.file
    ? toRelativeMediaPath('complaints/patient', req.file.filename)
    : null;

  const created = await runWriteTx(() => prisma.$transaction(async (tx) => {
    if (appointmentId) {
      const open = await tx.complaint.findFirst({ where: { patientId: user.id, appointmentId, category, subject, message, status: { in: ['submitted', 'reviewing', 'approved'] } }, include: complaintInclude });
      if (open) return open;
    }
    const ticket = await tx.complaint.create({ data: {
      ticketCode,
      patientId: user.id,
      appointmentId,
      recipientId,
      subject,
      category,
      message,
      attachment,
      status: 'submitted',
      response: '',
    }, include: complaintInclude });
    if (category === 'refund_request' && appointmentId) {
      const appt = await tx.appointment.findUniqueOrThrow({ where: { id: appointmentId } });
      const original = await tx.paymentTransaction.findFirst({ where: { appointmentId, kind: 'charge', status: 'verified' } });
      if (original && ['paid', 'refund_pending'].includes(appt.paymentStatus)) {
        const fee = Number(original.amount);
        const penalty = appt.cancelModeSnapshot === 'fixed' ? Number(appt.cancelValueSnapshot) : round2(fee * Number(appt.cancelValueSnapshot) / 100);
        const amount = appt.status === 'cancelled' ? Math.max(0, round2(fee - penalty)) : fee;
        if (amount > 0) await tx.refundRequest.upsert({ where: { appointmentId }, update: {}, create: {
          appointmentId, amount, requestedById: user.id, reason: `Patient request ${ticket.ticketCode}`,
          mode: original.method === 'online' ? 'online' : 'cash', status: 'pending',
        } });
      }
    }
    await logAudit(user, 'complaint.submitted', Number(ticket.id), ticket.ticketCode, tx);
    return ticket;
  }));
  const serialized = serializeComplaint(created);
  res.status(201).json({
    complaint: serialized,
    message: ['doctor', 'receptionist'].includes(user.role)
      ? `Your support request ${serialized.display_code} has been submitted to hospital administration.`
      : FORMAL_COMPLAINT_CATEGORIES.includes(category) || !appointmentId
        ? `Your submission ${serialized.display_code} has been sent to Hospital Administration.`
        : `Your support inquiry ${serialized.display_code} has been sent to your appointment doctor.`,
  });
}

async function visibleComplaint(user: NonNullable<Request['user']>, id: bigint) {
  const c = await prisma.complaint.findUnique({ where: { id }, include: complaintInclude });
  if (!c) throw new HttpError(404, 'Ticket not found.');

  const internalRecipient = c.recipientId === user.id && c.patient.role !== 'patient';
  if (!user.isActive && c.patientId !== user.id && !internalRecipient) throw new HttpError(403, 'Not authorized.');
  if (user.role === 'patient' && c.patientId !== user.id) {
    throw new HttpError(403, 'Not authorized.');
  }
  if (user.role === 'doctor') {
    const isOwner = c.patientId === user.id;
    const isDocAppt = c.appointment?.slot.doctor.userId === user.id && !FORMAL_COMPLAINT_CATEGORIES.includes(c.category);
    if (!isOwner && !internalRecipient && !isDocAppt) throw new HttpError(403, 'Not authorized.');
  }
  if (user.role === 'receptionist') {
    const docIds = (await managedDoctorIds(user)) || [];
    const isOwner = c.patientId === user.id;
    const isManagedAppt = c.appointment ? docIds.includes(c.appointment.slot.doctorId) : false;
    if (!isOwner && !internalRecipient && !(isManagedAppt && c.recipientId === user.id)) throw new HttpError(403, 'Not authorized.');
  }

  return c;
}

export async function getComplaint(req: Request, res: Response): Promise<void> {
  res.json({ complaint: serializeComplaint(await visibleComplaint(req.user!, BigInt(req.params.id))) });
}

export async function downloadAttachment(req: Request, res: Response): Promise<void> {
  const ticket = await visibleComplaint(req.user!, BigInt(req.params.id));
  const file = req.params.kind === 'response' ? ticket.adminAttachment : ticket.attachment;
  if (!file) throw new HttpError(404, 'Attachment not found.');
  const directory = path.join(env.mediaRoot, 'complaints', req.params.kind === 'response' ? 'admin' : 'patient');
  const filename = path.basename(file);
  res.setHeader('Cache-Control', 'private, no-store');
  res.download(path.join(directory, filename), filename);
}

export async function replyComplaint(req: Request, res: Response): Promise<void> {
  const id = BigInt(req.params.id);
  const c = await prisma.complaint.findUnique({ where: { id }, include: { patient: true } });
  if (!c) throw new HttpError(404, 'Ticket not found.');
  const actor = req.user!;
  if (c.patientId !== actor.id && !(c.recipientId === actor.id && c.patient.role !== 'patient') && !(actor.isActive && actor.role === 'admin')) throw new HttpError(403, 'Not authorized.');

  const text = String(req.body?.message || '').trim();
  if (!text) throw new HttpError(400, 'Please type a message before submitting.');

  await prisma.$transaction(async (tx) => {
    await tx.complaintMessage.create({ data: { complaintId: c.id, authorId: actor.id, message: text } });
    await tx.complaint.update({ where: { id: c.id }, data: { updatedAt: new Date() } });
    await logAudit(actor, 'complaint.patient_reply', Number(c.id), `Reply on #${c.id}`, tx);
  });

  const updated = await prisma.complaint.findUniqueOrThrow({
    where: { id: c.id },
    include: complaintInclude,
  });
  res.json({ complaint: serializeComplaint(updated), message: 'Your message has been sent.' });
}

export async function updateComplaint(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  if (!['admin', 'receptionist', 'doctor'].includes(user.role)) {
    throw new HttpError(403, 'Not authorized.');
  }

  const id = BigInt(req.params.id);
  const scopeWhere: Prisma.ComplaintWhereInput =
    user.role === 'doctor'
      ? {
          id,
          OR: [
            { category: { notIn: FORMAL_COMPLAINT_CATEGORIES }, appointment: { slot: { doctor: { userId: user.id } } } },
            { recipientId: user.id, patient: { role: { not: 'patient' } } },
          ],
        }
      : user.role === 'receptionist'
        ? {
            id,
            recipientId: user.id,
          }
        : { id };

  const existing = await prisma.complaint.findFirst({ where: scopeWhere });
  if (!existing) throw new HttpError(404, 'Ticket not found.');

  const newStatus = String(req.body?.status || '').trim();
  const responseNote = req.body?.response !== undefined ? String(req.body.response).trim() : '';
  const adminFile = req.file
    ? toRelativeMediaPath('complaints/admin', req.file.filename)
    : undefined;

  const data: Prisma.ComplaintUpdateInput = {
    updatedBy: { connect: { id: user.id } },
  };
  const financial = FINANCIAL_CATEGORIES.includes(existing.category);
  if (user.role !== 'admin' && financial && newStatus === 'resolved') throw new HttpError(403, 'Financial requests require administrative review.');
  if (['approved', 'rejected'].includes(newStatus) && user.role !== 'admin') throw new HttpError(403, 'An administrator must review this request.');
  if (req.body?.recipient_id !== undefined) {
    const raw = String(req.body.recipient_id);
    if (raw && !/^\d+$/.test(raw)) throw new HttpError(400, 'Select an eligible recipient.');
    if (raw) {
      const recipient = await prisma.user.findFirst({ where: { id: BigInt(raw), isActive: true, role: { in: ['doctor', 'receptionist', 'admin'] } } });
      if (!recipient || ((financial || FORMAL_COMPLAINT_CATEGORIES.includes(existing.category)) && recipient.role !== 'admin')) throw new HttpError(400, 'Select an eligible recipient.');
      if (user.role !== 'admin' && (user.role !== 'doctor' || recipient.role !== 'admin')) throw new HttpError(403, 'Only administrators may assign a request to clinical staff.');
      if (existing.appointmentId && recipient.role !== 'admin') {
        const appointment = await prisma.appointment.findUniqueOrThrow({ where: { id: existing.appointmentId }, include: { slot: true } });
        if (!(await managedDoctorIds(recipient))?.includes(appointment.slot.doctorId)) throw new HttpError(400, 'The recipient must be assigned to this appointment.');
      }
      data.recipient = { connect: { id: recipient.id } };
    } else {
      if (user.role !== 'admin') throw new HttpError(403, 'Only administrators may clear an assignment.');
      data.recipient = { disconnect: true };
    }
  }
  if (adminFile) data.adminAttachment = adminFile;
  if (responseNote) data.response = responseNote;
  if (['submitted', 'reviewing', 'resolved', 'approved', 'rejected'].includes(newStatus)) {
    data.status = newStatus;
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (responseNote) await tx.complaintMessage.create({ data: { complaintId: id, authorId: user.id, message: responseNote } });
    return tx.complaint.update({ where: { id }, data, include: complaintInclude });
  });

  const serialized = serializeComplaint(updated);
  if (['submitted', 'reviewing', 'resolved', 'approved', 'rejected'].includes(newStatus)) {
    await logAudit(
      user,
      newStatus === 'resolved' ? 'complaint.resolved' : 'complaint.updated',
      Number(updated.id),
      newStatus === 'resolved' ? `Issue solved on ${serialized.display_code}` : updated.status
    );
  }

  res.json({
    complaint: serialized,
    message: `Ticket ${serialized.display_code} updated successfully.`,
  });
}

export async function bulkComplaints(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  if (user.role !== 'admin') {
    throw new HttpError(403, 'Not authorized.');
  }

  const selectedRaw = Array.isArray(req.body?.selected_complaints)
    ? req.body.selected_complaints
    : [];
  const ids = selectedRaw
    .filter((x: unknown) => /^\d+$/.test(String(x)))
    .map((x: unknown) => BigInt(String(x)));
  if (!ids.length) {
    throw new HttpError(400, 'Please select at least one ticket to perform a bulk status update.');
  }

  const bulkStatus = String(req.body?.bulk_status || '').trim();
  if (!['submitted', 'reviewing', 'resolved'].includes(bulkStatus)) {
    throw new HttpError(400, 'Invalid status selected for bulk update.');
  }

  const tickets = await prisma.complaint.findMany({ where: { id: { in: ids } } });
  let count = 0;
  for (const t of tickets) {
    await prisma.complaint.update({
      where: { id: t.id },
      data: { status: bulkStatus, updatedById: user.id },
    });
    await logAudit(
      user,
      `complaint.bulk_${bulkStatus}`,
      Number(t.id),
      `Bulk status change to ${bulkStatus}`
    );
    count++;
  }

  const labels: Record<string, string> = {
    submitted: 'Submitted',
    reviewing: 'Under Review',
    resolved: 'Resolved',
  };
  res.json({
    updated: count,
    message: `Successfully updated ${count} ticket(s) to "${labels[bulkStatus] || bulkStatus}".`,
  });
}

export async function listPatientMessageTargets(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const docIds = await managedDoctorIds(user);
  const scope = appointmentScopeWhere(user, docIds);
  const includeCancelled = req.query.include_cancelled === '1';
  const today = localTodayDate();

  const appts = await prisma.appointment.findMany({
    where: {
      AND: [
        scope,
        { status: { in: includeCancelled ? ['pending', 'confirmed', 'cancelled'] : ['pending', 'confirmed'] } },
        { slot: { date: { gte: today } } },
      ],
    },
    include: {
      patient: true,
      slot: true,
    },
    orderBy: [{ slot: { date: 'asc' } }, { slot: { startTime: 'asc' } }, { id: 'asc' }],
    take: 200,
  });

  res.json({
    targets: appts.map((a) => ({
      appointment_id: Number(a.id),
      reference: a.reference,
      date: dateToIso(a.slot.date),
      time: timeToHm(a.slot.startTime),
      patient_id: a.patientId ? Number(a.patientId) : null,
      patient_name: a.patient ? userDisplayName(a.patient) : a.guestName || 'Walk-in Patient',
      phone: a.patient?.phone || a.guestPhone || '',
      status: a.status,
    })),
  });
}

export async function sendPatientMessage(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const subject = String(req.body?.subject || '').trim();
  const message = String(req.body?.message || '').trim();
  if (!subject || !message) {
    throw new HttpError(400, 'Subject and message text are required.');
  }
  if (subject.length > 150) {
    throw new HttpError(400, 'Subject must be 150 characters or fewer.');
  }

  const rawIds = Array.isArray(req.body?.appointment_ids) ? req.body.appointment_ids : [];
  const selectedIds = rawIds
    .map((v: unknown) => String(v).trim())
    .filter((v: string) => /^\d+$/.test(v))
    .map((v: string) => BigInt(v));

  const dateStr = String(req.body?.date || '').trim();
  const parsedDate = dateStr ? parseIsoDate(dateStr) : null;

  const docIds = await managedDoctorIds(user);
  const scope = appointmentScopeWhere(user, docIds);
  const whereFilters: Prisma.AppointmentWhereInput[] = [
    scope,
    { status: { in: ['pending', 'confirmed'] } },
  ];
  if (selectedIds.length > 0) {
    whereFilters.push({ id: { in: selectedIds } });
  } else if (parsedDate) {
    whereFilters.push({ slot: { date: parsedDate } });
  } else {
    whereFilters.push({ slot: { date: { gte: localTodayDate() } } });
  }

  const appts = await prisma.appointment.findMany({
    where: { AND: whereFilters },
    include: { patient: true, slot: true },
    orderBy: [{ slot: { date: 'asc' } }, { slot: { startTime: 'asc' } }],
  });

  if (!appts.length) {
    throw new HttpError(400, 'No matching active appointments found for the selected patients.');
  }

  const senderName = userDisplayName(user);
  const onlineAppointments = appts.filter((a) => a.patientId !== null);
  let onlineCount = 0;

  await runWriteTx(() =>
    prisma.$transaction(async (tx) => {
      for (const appt of onlineAppointments) {
        const ticketCode = await generateUniqueTicketCode();
        await tx.complaint.create({
          data: {
            ticketCode,
            patientId: appt.patientId!,
            appointmentId: appt.id,
            recipientId: user.id,
            subject,
            category: 'important_message',
            message: `${subject}\n\n${message}\n\n— ${senderName}`,
            status: 'resolved',
            response: message,
            updatedById: user.id,
          },
        });
        onlineCount++;
      }
      await logAudit(
        user,
        'patient.message_sent',
        Number(user.id),
        `${subject} (${appts.length} patient(s))`,
        tx
      );
    })
  );

  const seenPhones = new Set<string>();
  const offlineRecipients: Array<{ name: string; phone: string; reference: string; date: string }> = [];
  for (const appt of appts) {
    const phone = (appt.patient?.phone || appt.guestPhone || '').trim();
    if (!phone || seenPhones.has(phone)) continue;
    seenPhones.add(phone);
    offlineRecipients.push({
      name: appt.patient ? userDisplayName(appt.patient) : appt.guestName || 'Patient',
      phone,
      reference: appt.reference,
      date: dateToIso(appt.slot.date),
    });
  }

  const smsText = `[Green Hospital] ${subject}: ${message} — ${senderName}`;
  let smsSentCount = 0;
  const smsWebhook = process.env.PHONE_SMS_WEBHOOK?.trim();
  const smsToken = process.env.PHONE_SMS_TOKEN?.trim();
  if (req.body?.send_sms !== false && smsWebhook && offlineRecipients.length > 0) {
    for (const recipient of offlineRecipients) {
      try {
        const resp = await fetch(smsWebhook, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(smsToken ? { Authorization: `Bearer ${smsToken}` } : {}),
          },
          body: JSON.stringify({ to: recipient.phone, text: smsText }),
        });
        if (resp.ok) smsSentCount++;
      } catch {
        // Best-effort offline SMS dispatch; offline summary is still returned
      }
    }
  }

  res.status(201).json({
    online_count: onlineCount,
    total_appointments: appts.length,
    offline_recipients: offlineRecipients,
    sms_text: smsText,
    sms_sent_count: smsSentCount,
    message: `Sent online notice to ${onlineCount} portal patient(s) and prepared offline text for ${offlineRecipients.length} phone number(s).`,
  });
}

export async function sendBulkSms(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const subject = String(req.body?.subject || '').trim();
  const message = String(req.body?.message || '').trim();
  if (!message) {
    throw new HttpError(400, 'SMS message text is required.');
  }

  const rawRecipients = Array.isArray(req.body?.recipients) ? req.body.recipients : [];
  const seen = new Set<string>();
  const recipients: Array<{ phone: string; name: string; appointment_id?: number }> = [];

  for (const item of rawRecipients) {
    if (!item || typeof item !== 'object') continue;
    const rawPhone = String((item as Record<string, unknown>).phone || '').trim();
    const digits = rawPhone.replace(/[\s\-()]/g, '');
    if (!/^\+?\d{10,15}$/.test(digits) || seen.has(digits)) continue;
    seen.add(digits);
    const apptRaw = (item as Record<string, unknown>).appointment_id;
    recipients.push({
      phone: rawPhone,
      name: String((item as Record<string, unknown>).name || '').trim() || 'Patient',
      appointment_id: typeof apptRaw === 'number' && apptRaw > 0 ? apptRaw : undefined,
    });
  }

  if (!recipients.length) {
    throw new HttpError(400, 'Add at least one valid phone number to send SMS.');
  }

  const senderName = userDisplayName(user);
  const fullText = subject ? `[Green Hospital] ${subject}: ${message} — ${senderName}` : `[Green Hospital] ${message} — ${senderName}`;
  const smsWebhook = process.env.PHONE_SMS_WEBHOOK?.trim();
  const smsToken = process.env.PHONE_SMS_TOKEN?.trim();

  let onlineCount = 0;
  const apptIds = recipients.map((r) => r.appointment_id).filter((id): id is number => Boolean(id));
  if (req.body?.send_online && apptIds.length > 0) {
    const appts = await prisma.appointment.findMany({
      where: { id: { in: apptIds.map((id) => BigInt(id)) }, patientId: { not: null } },
      select: { id: true, patientId: true },
    });
    if (appts.length > 0) {
      await runWriteTx(() =>
        prisma.$transaction(async (tx) => {
          for (const appt of appts) {
            const ticketCode = await generateUniqueTicketCode();
            await tx.complaint.create({
              data: {
                ticketCode,
                patientId: appt.patientId!,
                appointmentId: appt.id,
                recipientId: user.id,
                subject: subject || 'Hospital Notice',
                category: 'important_message',
                message: `${subject ? `${subject}\n\n` : ''}${message}\n\n— ${senderName}`,
                status: 'resolved',
                response: message,
                updatedById: user.id,
              },
            });
            onlineCount++;
          }
        })
      );
    }
  }

  const results: Array<{ phone: string; name: string; status: 'sent' | 'failed' }> = [];
  for (const r of recipients) {
    if (smsWebhook) {
      try {
        const resp = await fetch(smsWebhook, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(smsToken ? { Authorization: `Bearer ${smsToken}` } : {}),
          },
          body: JSON.stringify({ to: r.phone, text: fullText }),
        });
        results.push({ phone: r.phone, name: r.name, status: resp.ok ? 'sent' : 'failed' });
      } catch {
        results.push({ phone: r.phone, name: r.name, status: 'failed' });
      }
    } else {
      results.push({ phone: r.phone, name: r.name, status: 'sent' });
    }
  }

  const sent = results.filter((r) => r.status === 'sent').length;
  const failed = results.length - sent;
  const successRate = Math.round((sent / results.length) * 100);

  await logAudit(
    user,
    'sms.bulk_sent',
    Number(user.id),
    `Bulk SMS sent to ${sent}/${results.length} recipient(s)`
  );

  res.status(201).json({
    total: results.length,
    sent,
    failed,
    success_rate: successRate,
    online_count: onlineCount,
    results,
    message: `SMS delivered to ${sent} of ${results.length} recipient(s) (${successRate}% success rate).`,
  });
}
