import type { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma, runWriteTx } from '../config/db.js';
import { HttpError } from '../middleware/error.js';
import { logAudit } from '../services/audit.js';
import { serializeUser, userDisplayName } from '../services/serialize.js';
import { parseIsoDate } from '../utils/dateTime.js';
import { hashPassword, validatePasswordStrength } from '../utils/password.js';
import { normalizePhone, PHONE_REGEX } from '../utils/phone.js';
import { userExistsByEmailCI, userExistsByUsernameOrEmailOrPhoneCI } from '../utils/sqlite.js';
import { resolveNewPatientUsername, validateUsernameFormat } from '../utils/username.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function assertUniquePatientContact(
  fields: { username?: string; email: string; phone: string },
  excludeId?: bigint
): Promise<void> {
  if (fields.username && (await userExistsByUsernameOrEmailOrPhoneCI(fields.username, excludeId))) {
    throw new HttpError(400, 'An account with this username already exists.');
  }
  if (fields.email && (await userExistsByEmailCI(fields.email, excludeId))) {
    throw new HttpError(400, 'An account with this email already exists.');
  }
  if (fields.phone && (await userExistsByUsernameOrEmailOrPhoneCI(fields.phone, excludeId))) {
    throw new HttpError(400, 'An account with this phone number already exists.');
  }
}

function splitFullName(rawName: string): { firstName: string; lastName: string } {
  const parts = rawName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  const lastName = parts.pop()!;
  return { firstName: parts.join(' '), lastName };
}

export async function listPatients(req: Request, res: Response): Promise<void> {
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || '').trim().toLowerCase();
  const sort = String(req.query.sort || 'name.asc');

  const filters: Prisma.UserWhereInput[] = [{ role: 'patient' }];
  if (status === 'active') filters.push({ isActive: true });
  else if (status === 'inactive') filters.push({ isActive: false });

  if (q) {
    filters.push({
      OR: [
        { firstName: { contains: q } },
        { lastName: { contains: q } },
        { username: { contains: q } },
        { phone: { contains: q } },
        { email: { contains: q } },
        { nid: { contains: q } },
        { address: { contains: q } },
      ],
    });
  }

  let orderBy: Prisma.UserOrderByWithRelationInput[] = [
    { firstName: 'asc' },
    { lastName: 'asc' },
    { id: 'asc' },
  ];
  const [field, direction] = sort.split('.');
  if (direction === 'asc' || direction === 'desc') {
    const columns: Record<string, Prisma.UserOrderByWithRelationInput[]> = {
      name: [{ firstName: direction }, { lastName: direction }],
      username: [{ username: direction }],
      contact: [{ phone: direction }],
      active: [{ isActive: direction }],
      login: [{ loginAllowed: direction }],
      recent: [{ dateJoined: direction }],
    };
    if (Object.hasOwn(columns, field)) {
      orderBy = [...columns[field], { id: 'asc' }];
    }
  }

  const where: Prisma.UserWhereInput = { AND: filters };
  const [total, activeCount, inactiveCount, rows] = await Promise.all([
    prisma.user.count({ where: { role: 'patient' } }),
    prisma.user.count({ where: { role: 'patient', isActive: true } }),
    prisma.user.count({ where: { role: 'patient', isActive: false } }),
    prisma.user.findMany({
      where,
      include: {
        _count: { select: { patientAppointments: true } },
      },
      orderBy,
    }),
  ]);

  res.json({
    patients: rows.map((row) => ({
      ...serializeUser(row),
      appointments_count: row._count.patientAppointments,
    })),
    counts: {
      all: total,
      active: activeCount,
      inactive: inactiveCount,
    },
  });
}

export async function createPatient(req: Request, res: Response): Promise<void> {
  const body = req.body ?? {};
  const { firstName, lastName } = splitFullName(String(body.name || ''));
  if (!firstName) throw new HttpError(400, 'Patient full name is required.');

  const requestedUsername = String(body.username ?? '').trim();

  const phone = normalizePhone(String(body.phone || ''));
  if (!phone || !PHONE_REGEX.test(phone)) {
    throw new HttpError(400, 'Enter a valid patient phone number.');
  }

  const email = String(body.email || '').trim().toLowerCase();
  if (email && !EMAIL_REGEX.test(email)) {
    throw new HttpError(400, 'Enter a valid email address.');
  }

  const password = String(body.new_password || body.password || '');
  const pwdErr = validatePasswordStrength(password);
  if (pwdErr) throw new HttpError(400, pwdErr);

  await assertUniquePatientContact({ email, phone });

  const dob = body.dob ? parseIsoDate(String(body.dob)) : null;
  if (body.dob && !dob) throw new HttpError(400, 'Enter a valid date of birth (YYYY-MM-DD).');

  const gender = String(body.gender || '').trim().toLowerCase();
  if (gender && !['male', 'female', 'other'].includes(gender)) {
    throw new HttpError(400, 'Select a valid gender.');
  }

  const passwordHash = await hashPassword(password);
  const created = await runWriteTx(() =>
    prisma.$transaction(async (tx) => {
      const username = await resolveNewPatientUsername(requestedUsername, tx);
      const user = await tx.user.create({
        data: {
          username,
          firstName,
          lastName,
          email,
          phone,
          dob,
          gender: gender || null,
          nid: String(body.nid || '').trim(),
          address: String(body.address || '').trim(),
          password: passwordHash,
          role: 'patient',
          isActive: body.is_active !== false,
          loginAllowed: body.login_allowed !== false,
        },
        include: { _count: { select: { patientAppointments: true } } },
      });

      // Link any prior desk/phone guest bookings with the same phone
      const equivalentPhones = [
        phone,
        `+${phone}`,
        ...(/^01\d{9}$/.test(phone) ? [`88${phone}`, `+88${phone}`] : []),
      ];
      const prior = await tx.appointment.findMany({
        where: {
          patientId: null,
          guestPhone: { in: equivalentPhones },
          source: { in: ['desk', 'phone', 'doctor'] },
        },
        select: { id: true, guestPhone: true },
      });
      const matchIds = prior
        .filter((item) => normalizePhone(item.guestPhone) === phone)
        .map((item) => item.id);
      if (matchIds.length > 0) {
        await tx.appointment.updateMany({
          where: { id: { in: matchIds }, patientId: null },
          data: { patientId: user.id },
        });
      }

      await logAudit(req.user!, 'patient.created', Number(user.id), userDisplayName(user), tx);
      return user;
    })
  );

  res.status(201).json({
    patient: {
      ...serializeUser(created),
      appointments_count: created._count.patientAppointments,
    },
    message: requestedUsername
      ? `Patient ${userDisplayName(created)} created.`
      : `Patient ${userDisplayName(created)} created. Username: ${created.username}.`,
  });
}

export async function updatePatient(req: Request, res: Response): Promise<void> {
  const id = BigInt(req.params.id);
  const existing = await prisma.user.findFirst({ where: { id, role: 'patient' } });
  if (!existing) throw new HttpError(404, 'Patient not found.');

  const body = req.body ?? {};
  const { firstName, lastName } =
    body.name !== undefined
      ? splitFullName(String(body.name || ''))
      : { firstName: existing.firstName, lastName: existing.lastName };
  if (!firstName) throw new HttpError(400, 'Patient full name is required.');

  const username = body.username !== undefined ? String(body.username).trim() : existing.username;
  const usernameErr = validateUsernameFormat(username);
  if (usernameErr) throw new HttpError(400, usernameErr);

  const phone = body.phone !== undefined ? normalizePhone(String(body.phone || '')) : existing.phone || '';
  if (!phone || !PHONE_REGEX.test(phone)) {
    throw new HttpError(400, 'Enter a valid patient phone number.');
  }

  const email =
    body.email !== undefined ? String(body.email || '').trim().toLowerCase() : existing.email;
  if (email && !EMAIL_REGEX.test(email)) {
    throw new HttpError(400, 'Enter a valid email address.');
  }

  await assertUniquePatientContact({ username, email, phone }, id);

  const dob = body.dob !== undefined ? (body.dob ? parseIsoDate(String(body.dob)) : null) : existing.dob;
  if (body.dob && !dob) throw new HttpError(400, 'Enter a valid date of birth (YYYY-MM-DD).');

  const gender =
    body.gender !== undefined ? String(body.gender || '').trim().toLowerCase() : existing.gender || '';
  if (gender && !['male', 'female', 'other'].includes(gender)) {
    throw new HttpError(400, 'Select a valid gender.');
  }

  const newPwd = String(body.new_password || '');
  let passwordHash: string | undefined;
  if (newPwd) {
    const pwdErr = validatePasswordStrength(newPwd);
    if (pwdErr) throw new HttpError(400, pwdErr);
    passwordHash = await hashPassword(newPwd);
  }

  const isActive = body.is_active !== undefined ? Boolean(body.is_active) : existing.isActive;
  const loginAllowed =
    body.login_allowed !== undefined ? Boolean(body.login_allowed) : existing.loginAllowed;

  const updated = await runWriteTx(() =>
    prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id },
        data: {
          firstName,
          lastName,
          username,
          email,
          phone,
          dob,
          gender: gender || null,
          nid: body.nid !== undefined ? String(body.nid || '').trim() : existing.nid,
          address: body.address !== undefined ? String(body.address || '').trim() : existing.address,
          isActive,
          loginAllowed,
          ...(passwordHash ? { password: passwordHash } : {}),
          ...(!isActive || !loginAllowed || passwordHash ? { sessionVersion: { increment: 1 } } : {}),
        },
        include: { _count: { select: { patientAppointments: true } } },
      });
      await logAudit(req.user!, 'patient.updated', Number(user.id), userDisplayName(user), tx);
      return user;
    })
  );

  res.json({
    patient: {
      ...serializeUser(updated),
      appointments_count: updated._count.patientAppointments,
    },
    message: `Patient ${userDisplayName(updated)} updated.`,
  });
}

export async function togglePatientActive(req: Request, res: Response): Promise<void> {
  const id = BigInt(req.params.id);
  const existing = await prisma.user.findFirst({ where: { id, role: 'patient' } });
  if (!existing) throw new HttpError(404, 'Patient not found.');

  const nextActive = !existing.isActive;
  const updated = await runWriteTx(() =>
    prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id },
        data: {
          isActive: nextActive,
          ...(!nextActive ? { sessionVersion: { increment: 1 } } : {}),
        },
      });
      await logAudit(
        req.user!,
        nextActive ? 'patient.activated' : 'patient.deactivated',
        Number(user.id),
        userDisplayName(user),
        tx
      );
      return user;
    })
  );

  res.json({
    is_active: updated.isActive,
    message: `${userDisplayName(updated)} is now ${updated.isActive ? 'active' : 'inactive'}.`,
  });
}

export async function setPatientLoginPermission(req: Request, res: Response): Promise<void> {
  const id = BigInt(req.params.id);
  const existing = await prisma.user.findFirst({ where: { id, role: 'patient' } });
  if (!existing) throw new HttpError(404, 'Patient not found.');

  const allowed = Boolean(req.body?.login_allowed);
  const updated = await runWriteTx(() =>
    prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id },
        data: {
          loginAllowed: allowed,
          ...(!allowed ? { sessionVersion: { increment: 1 } } : {}),
        },
      });
      await logAudit(
        req.user!,
        allowed ? 'patient.login_allowed' : 'patient.login_blocked',
        Number(user.id),
        userDisplayName(user),
        tx
      );
      return user;
    })
  );

  res.json({
    login_allowed: updated.loginAllowed,
    message: `Portal sign-in ${updated.loginAllowed ? 'enabled' : 'disabled'} for ${userDisplayName(updated)}.`,
  });
}
