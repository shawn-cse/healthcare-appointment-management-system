import crypto from 'node:crypto';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureDatabaseSchema, prisma } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import app from '../src/app.js';
import {
  cancelAppointment,
  collectedRevenueShares,
  createAppointment,
  feeFor,
  recordCashPayment,
} from '../src/services/appointments.js';
import { approveRefund, finalizeCashRefund } from '../src/services/refunds.js';
import { addDaysDate, dateToIso, localStartUtc, localTodayDate, parseIsoDate, parseTimeStr } from '../src/utils/dateTime.js';
import { hashPassword, verifyPassword } from '../src/utils/password.js';

function makeDjangoPbkdf2Hash(password: string): string {
  const salt = 'TestSalt123456';
  const iterations = 100000;
  const derived = crypto.pbkdf2Sync(password, salt, iterations, 32, 'sha256').toString('base64');
  return `pbkdf2_sha256$${iterations}$${salt}$${derived}`;
}

async function resetTestDb() {
  await prisma.$executeRawUnsafe('PRAGMA foreign_keys = OFF');
  try {
    const tables = [
      'hospital_auditevent',
      'hospital_complaintmessage',
      'hospital_complaint',
      'hospital_refundrequest',
      'hospital_paymenttransaction',
      'hospital_appointment',
      'hospital_appointmentslot',
      'hospital_weeklyavailability',
      'hospital_doctorprofile_receptionists',
      'hospital_doctorprofile',
      'hospital_chamber',
      'hospital_department',
      'hospital_hospitalpolicy',
      'hospital_phonechallenge',
      'hospital_user',
    ];
    for (const table of tables) {
      await prisma.$executeRawUnsafe(`DELETE FROM "${table}"`);
    }
    try {
      await prisma.$executeRawUnsafe(`DELETE FROM sqlite_sequence`);
    } catch {
      // sqlite_sequence is created only after the first AUTOINCREMENT insert
    }
  } finally {
    await prisma.$executeRawUnsafe('PRAGMA foreign_keys = ON');
  }
}

describe('Green Hospital TypeScript + SQLite Integration Suite', () => {
  let deptId: bigint;
  let adminUser: Awaited<ReturnType<typeof prisma.user.create>>;
  let doctorUser: Awaited<ReturnType<typeof prisma.user.create>>;
  let docProfile: Awaited<ReturnType<typeof prisma.doctorProfile.create>>;
  let otherDoctorUser: Awaited<ReturnType<typeof prisma.user.create>>;
  let otherDocProfile: Awaited<ReturnType<typeof prisma.doctorProfile.create>>;
  let receptionUser: Awaited<ReturnType<typeof prisma.user.create>>;
  let patientUser: Awaited<ReturnType<typeof prisma.user.create>>;
  let otherPatientUser: Awaited<ReturnType<typeof prisma.user.create>>;
  let slotOneId: bigint;
  let slotTwoId: bigint;
  let futureDate: Date;

  let adminToken: string;
  let doctorToken: string;
  let receptionToken: string;
  let patientToken: string;
  let otherPatientToken: string;
  let otherDoctorToken: string;

  beforeAll(async () => {
    await ensureDatabaseSchema();
  });

  afterAll(async () => {
    await resetTestDb();
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await resetTestDb();
    await prisma.hospitalPolicy.create({ data: { id: 1 } });

    const dept = await prisma.department.create({
      data: { name: 'Cardiology', slug: 'cardiology', isActive: true },
    });
    deptId = dept.id;

    const pwAdmin = await hashPassword('secureAdmin123!');
    const pwDoc = await hashPassword('secureDoctor123!');
    const pwRec = await hashPassword('secureReception123!');
    const pwPat = await hashPassword('securePatient123!');

    adminUser = await prisma.user.create({
      data: {
        username: 'admin',
        password: pwAdmin,
        firstName: 'Hospital',
        lastName: 'Admin',
        role: 'admin',
        phone: '01911111111',
        email: 'admin@greenhospital.local',
        isStaff: true,
        isSuperuser: true,
      },
    });

    doctorUser = await prisma.user.create({
      data: {
        username: 'doctor.one',
        password: pwDoc,
        firstName: 'Karim',
        lastName: 'Doctor',
        role: 'doctor',
        phone: '01811111111',
        email: 'karim@example.org',
      },
    });

    docProfile = await prisma.doctorProfile.create({
      data: {
        userId: doctorUser.id,
        departmentId: deptId,
        initialFee: 1000,
        followupFee: 800,
        followupWithinDays: 30,
        reportFee: 500,
        cancelFeeMode: 'percent',
        cancelFeeValue: 15,
      },
    });

    otherDoctorUser = await prisma.user.create({
      data: {
        username: 'doctor.two',
        password: pwDoc,
        firstName: 'Tariq',
        lastName: 'Second',
        role: 'doctor',
        phone: '01822222222',
        email: 'tariq@example.org',
      },
    });

    otherDocProfile = await prisma.doctorProfile.create({
      data: {
        userId: otherDoctorUser.id,
        departmentId: deptId,
      },
    });

    receptionUser = await prisma.user.create({
      data: {
        username: 'reception.one',
        password: pwRec,
        firstName: 'Shirin',
        lastName: 'Reception',
        role: 'receptionist',
        phone: '01711111111',
        email: 'reception@example.org',
      },
    });

    await prisma.doctorReceptionist.create({
      data: { doctorProfileId: docProfile.id, userId: receptionUser.id },
    });

    patientUser = await prisma.user.create({
      data: {
        username: 'patient1',
        email: 'patient1@greenhospital.local',
        password: pwPat,
        role: 'patient',
        phone: '01611111111',
        firstName: 'Amin',
        lastName: 'Ahmed',
        dob: parseIsoDate('1990-01-01'),
      },
    });

    otherPatientUser = await prisma.user.create({
      data: {
        username: 'patient2',
        email: 'patient2@greenhospital.local',
        password: pwPat,
        role: 'patient',
        phone: '01622222222',
        firstName: 'Other',
        lastName: 'Patient',
        dob: parseIsoDate('1992-02-02'),
      },
    });

    futureDate = addDaysDate(localTodayDate(), 5);
    const start15 = parseTimeStr('15:00')!;
    const end1530 = parseTimeStr('15:30')!;

    await prisma.weeklyAvailability.create({
      data: {
        doctorId: docProfile.id,
        weekday: (futureDate.getUTCDay() + 6) % 7,
        startTime: start15,
        endTime: end1530,
        capacity: 1,
      },
    });

    const slot1 = await prisma.appointmentSlot.create({
      data: {
        doctorId: docProfile.id,
        date: futureDate,
        startTime: start15,
        endTime: end1530,
        capacity: 1,
      },
    });
    slotOneId = slot1.id;

    const slot2 = await prisma.appointmentSlot.create({
      data: {
        doctorId: otherDocProfile.id,
        date: futureDate,
        startTime: start15,
        endTime: end1530,
        capacity: 2,
      },
    });
    slotTwoId = slot2.id;

    const loginStaff = async (identifier: string, password: string) => {
      const r = await request(app)
        .post('/api/auth/login')
        .send({ identifier, password, portal: 'staff' });
      return r.body.token as string;
    };
    const loginPatient = async (identifier: string, password: string) => {
      const r = await request(app)
        .post('/api/auth/login')
        .send({ identifier, password, portal: 'patient' });
      return r.body.token as string;
    };

    adminToken = await loginStaff('admin', 'secureAdmin123!');
    doctorToken = await loginStaff('doctor.one', 'secureDoctor123!');
    otherDoctorToken = await loginStaff('doctor.two', 'secureDoctor123!');
    receptionToken = await loginStaff('reception.one', 'secureReception123!');
    patientToken = await loginPatient('patient1', 'securePatient123!');
    otherPatientToken = await loginPatient('patient2', 'securePatient123!');
  });

  it('grounds assistant answers in the live catalog and refuses staff, expired sessions, and unsafe model output', async () => {
    let plan: Record<string, unknown> = { tool: 'doctors', query: 'Cardiology', topic: 'fees' };
    const model = vi.fn(async () => Response.json({ message: { content: JSON.stringify(plan) } }));
    vi.stubGlobal('fetch', model);
    try {
      const ask = (message: string) => request(app).post('/api/assistant/chat').send({ message });
      await prisma.doctorProfile.update({ where: { id: docProfile.id }, data: { initialFee: 1475 } });
      const pediatrics = await prisma.department.create({ data: { name: 'Pediatrics', slug: 'pediatrics' } });
      const specialist = await prisma.user.create({
        data: { username: 'pediatric.doctor', firstName: 'Pediatric', lastName: 'Doctor', role: 'doctor', password: doctorUser.password },
      });
      await prisma.doctorProfile.create({
        data: { userId: specialist.id, departmentId: pediatrics.id, qualifications: 'Fellow Pediatric Cardiology' },
      });
      const search = await ask('হৃদরোগ বিশেষজ্ঞের ফি কত?').expect(200);
      expect(search.headers['cache-control']).toBe('no-store');
      expect(search.body.language).toBe('bn');
      expect(JSON.stringify(search.body)).toContain('1,475');
      expect(JSON.stringify(search.body)).not.toContain(doctorUser.email);
      expect(JSON.stringify(search.body)).not.toContain(receptionUser.phone);
      expect(JSON.stringify(search.body)).not.toContain('Pediatric Doctor');
      expect(search.body.focus).toBe('Cardiology');

      plan = { tool: 'doctors', query: 'irrelevant', topic: 'fees' };
      const followUp = await request(app).post('/api/assistant/chat')
        .send({ message: 'What are their fees?', focus: 'Cardiology' }).expect(200);
      expect(followUp.body.cards).toHaveLength(2);

      plan = { tool: 'unknown', query: 'incorrect' };
      const shortFollowUp = await request(app).post('/api/assistant/chat')
        .send({ message: 'How much does it cost?', focus: 'Karim' }).expect(200);
      expect(shortFollowUp.body.cards[0].lines.join(' ')).toContain('1,475');
      const sameDay = await request(app).post('/api/assistant/chat').send({
        message: 'What about that day?', focus: 'Karim',
        history: [
          { role: 'user', content: `Could I see Dr. Karim on ${dateToIso(futureDate)}?` },
          { role: 'assistant', content: 'His appointment options.' },
          { role: 'user', content: 'What is his consultation fee?' },
        ],
      }).expect(200);
      expect(sameDay.body.cards[0].lines[0]).toContain(dateToIso(futureDate));
      const contact = await request(app).post('/api/assistant/chat')
        .send({ message: 'Where is the hospital located?', focus: 'Karim' }).expect(200);
      expect(contact.body.text).toContain(env.hospitalAddress);
      plan = { tool: 'hospital', topic: 'contact' };
      const namedDoctor = await request(app).post('/api/assistant/chat').set('Authorization', `Bearer ${patientToken}`)
        .send({ message: 'What is the consultation fee for Dr. Karim Doctor?' }).expect(200);
      expect(namedDoctor.body.cards[0].lines.join(' ')).toContain('1,475');

      plan = { tool: 'slots', query: 'Karim', date: '2099-01-01', time: '22:00' };
      const slots = await ask('Show open sessions for Karim').expect(200);
      expect(slots.body.cards[0].href).toContain('/login/patient?next=');
      expect(slots.body.cards[0].slot).toBeUndefined();
      await prisma.appointmentSlot.update({ where: { id: slotOneId }, data: { isOpen: false } });
      expect((await ask(`Show sessions for Karim on ${dateToIso(futureDate)}`).expect(200)).body.cards).toEqual([]);

      plan = { tool: 'medical', content: 'Fabricated prescription', query: 'private data' };
      expect((await ask('Can you prescribe a medicine?').expect(200)).text).not.toContain('Fabricated prescription');
      plan = { tool: 'sql', query: 'anything' };
      await ask('List private records.').expect(503);
      await ask('Hospital details').set('Authorization', `Bearer ${receptionToken}`).expect(403);
      await ask('Hospital details').set('Authorization', 'Bearer invalid').expect(401);
      await ask('x'.repeat(701)).expect(400);
      expect(model).toHaveBeenCalledTimes(9);
      await request(app).get('/api/health').expect(200);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('answers common questions with the right facts and clarifies an incomplete model lookup', async () => {
    let plan: Record<string, string> = { tool: 'hospital', topic: 'contact' };
    const model = vi.fn(async () => Response.json({ message: { content: JSON.stringify(plan) } }));
    vi.stubGlobal('fetch', model);
    try {
      await prisma.user.create({
        data: { username: 'assistant.patient', role: 'patient', password: patientUser.password },
      });
      const signedIn = await request(app).post('/api/auth/login')
        .send({ identifier: 'assistant.patient', password: 'securePatient123!', portal: 'patient' }).expect(200);
      const ask = (message: string, history?: Array<{ role: string; content: string }>) => request(app).post('/api/assistant/chat')
        .set('Authorization', `Bearer ${signedIn.body.token}`).send({ message, history }).expect(200);
      const greeting = await request(app).post('/api/assistant/chat').send({ message: 'hello hi' }).expect(200);
      expect(greeting.body.text).toBe('Hello. How can I help you today?');
      expect((await ask('find doctor for me')).body.text).toBe('Which specialty or doctor are you looking for?');
      expect((await ask('হ্যালো')).body).toMatchObject({ language: 'bn', text: 'স্বাগতম। আজ আপনাকে কীভাবে সাহায্য করতে পারি?' });
      expect((await ask('একজন ডাক্তার খুঁজে দিন')).body.links[0].href).toBe('/doctors');
      expect((await ask('bye')).body.text).toBe('Goodbye. Take care.');
      expect((await ask('how many department here')).body.text).toBe('The public directory lists 1 department.');
      expect((await ask('location')).body.text).toContain(env.hospitalAddress);
      await prisma.user.create({ data: { username: 'inactive.employee', role: 'receptionist', isActive: false, password: patientUser.password } });
      const headcount = await ask('how many staff here');
      expect(headcount.body.text).toContain('4 active accounts');
      expect(headcount.text).not.toContain('inactive.employee');
      expect(headcount.text).not.toContain(receptionUser.email);
      const visit = await ask('What is your address and when do you close?');
      expect(visit.body.text).toContain(env.hospitalAddress);
      expect(visit.body.text).toContain('10:00 PM');
      const specialtyCount = await ask('How many doctors are in Cardiology?');
      expect(specialtyCount.body.text).toContain('2 doctors in that specialty');
      const followUp = await ask('And receptionists?', [{ role: 'user', content: 'How many employees are there?' }]);
      expect(followUp.body.text).toContain('1 active receptionist.');
      expect(model).not.toHaveBeenCalled();
      const result = await ask('Cardiologist');
      expect(result.body.focus).toBe('Cardiology');
      expect(result.body.cards[0].title).toContain('Karim Doctor');
      expect(model).toHaveBeenCalledOnce();
      plan = { tool: 'hospital' };
      expect((await ask('Where do I leave my bicycle?')).body.text).toMatch(/^What would you like me to check\?/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('scopes patient assistant records and requires a patient-owned review with explicit confirmation', async () => {
    const plan: Record<string, unknown> = { tool: 'appointments', view: 'all' };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ message: { content: JSON.stringify(plan) } })));
    try {
      const existing = await createAppointment({ actor: otherPatientUser, slotId: slotTwoId });
      const ask = (token?: string) => {
        const req = request(app).post('/api/assistant/chat').send({ message: 'List appointments' });
        return token ? req.set('Authorization', `Bearer ${token}`) : req;
      };
      plan.query = existing.reference;
      expect((await ask().expect(200)).text).not.toContain(existing.reference);
      expect((await ask(patientToken).expect(200)).body.cards).toEqual([]);
      expect((await ask(otherPatientToken).expect(200)).body.cards[0].title).toContain(existing.reference);
      expect((await ask(otherPatientToken).expect(200)).text).not.toContain(otherPatientUser.phone);
      plan.tool = 'hospital';
      delete plan.query;
      const upcoming = await request(app).post('/api/assistant/chat').set('Authorization', `Bearer ${otherPatientToken}`)
        .send({ message: 'Show my upcoming appointments' }).expect(200);
      expect(upcoming.body.cards[0].title).toContain(existing.reference);
      plan.tool = 'appointments';
      plan.query = existing.reference;
      await prisma.user.update({ where: { id: otherPatientUser.id }, data: { isActive: false } });
      expect((await ask(otherPatientToken).expect(200)).body.cards).toBeUndefined();

      const review = (token: string) => request(app).post('/api/assistant/bookings/review')
        .set('Authorization', `Bearer ${token}`).send({ slot: String(slotOneId), visit: 'first', payment: 'cash' });
      const approve = (token: string, draft: string, confirmed: boolean) => request(app).post('/api/assistant/bookings/confirm')
        .set('Authorization', `Bearer ${token}`).send({ token: draft, confirmed });
      await review(receptionToken).expect(403);
      await request(app).post('/api/assistant/bookings/review').send({ slot: String(slotOneId), visit: 'first', payment: 'cash' }).expect(401);
      const first = await review(patientToken).expect(200);
      expect(first.body.fee).toBe(1000);
      expect(await prisma.appointment.count({ where: { slotId: slotOneId } })).toBe(0);
      await approve(patientToken, first.body.token, false).expect(400);
      await approve(otherPatientToken, first.body.token, true).expect(403);
      await prisma.user.update({ where: { id: otherPatientUser.id }, data: { isActive: true } });
      await approve(otherPatientToken, first.body.token, true).expect(409);
      await prisma.doctorProfile.update({ where: { id: docProfile.id }, data: { initialFee: 1400 } });
      await approve(patientToken, first.body.token, true).expect(409);
      expect(await prisma.appointment.count({ where: { slotId: slotOneId } })).toBe(0);

      const latest = await review(patientToken).expect(200);
      const [a, b] = await Promise.all([
        approve(patientToken, latest.body.token, true).expect(201),
        approve(patientToken, latest.body.token, true).expect(201),
      ]);
      expect(a.body).toEqual(b.body);
      const saved = await prisma.appointment.findMany({ where: { slotId: slotOneId } });
      expect(saved).toHaveLength(1);
      expect(saved[0].patientId).toBe(patientUser.id);
      expect(Number(saved[0].fee)).toBe(1400);
      await review(patientToken).expect(409);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('verifies legacy Django pbkdf2_sha256 hashes seamlessly alongside bcrypt', async () => {
    const djangoHash = makeDjangoPbkdf2Hash('abc123');
    expect(await verifyPassword('abc123', djangoHash)).toBe(true);
    expect(await verifyPassword('wrong', djangoHash)).toBe(false);

    await prisma.user.update({
      where: { id: patientUser.id },
      data: { password: djangoHash },
    });
    const res = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'patient1', password: 'abc123', portal: 'patient' });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
  });

  it('enforces patient booking, capacity lock, and 6-char alphanumeric references', async () => {
    const app1 = await createAppointment({
      actor: patientUser,
      slotId: slotOneId,
      patientId: patientUser.id,
      visitType: 'first',
      source: 'web',
    });
    expect(Number(app1.fee)).toBe(1000);
    expect(app1.status).toBe('confirmed');
    expect(app1.serialNumber).toBe(1);
    expect(app1.reference).toMatch(/^[A-Z0-9]{6}$/);

    await expect(
      createAppointment({
        actor: patientUser,
        slotId: slotOneId,
        patientId: patientUser.id,
        visitType: 'first',
        source: 'web',
      })
    ).rejects.toThrow();
  });

  it('forbids staff from booking unassigned doctor and patients from booking other accounts', async () => {
    await expect(
      createAppointment({
        actor: receptionUser,
        slotId: slotTwoId,
        patientId: null,
        name: 'Telephone caller',
        phone: '01733333333',
        source: 'phone',
      })
    ).rejects.toThrow(/assigned/i);

    await expect(
      createAppointment({
        actor: patientUser,
        slotId: slotOneId,
        patientId: otherPatientUser.id,
        name: 'Other',
        phone: '01622222222',
        source: 'web',
      })
    ).rejects.toThrow(/own account/i);
  });

  it('enforces follow-up eligibility based on completed visit within window', async () => {
    await expect(
      feeFor(docProfile, 'followup', { patient: patientUser, appointmentDate: futureDate })
    ).rejects.toThrow();

    const earlierSlot = await prisma.appointmentSlot.create({
      data: {
        doctorId: docProfile.id,
        date: addDaysDate(futureDate, -10),
        startTime: parseTimeStr('10:00')!,
        endTime: parseTimeStr('10:30')!,
        capacity: 1,
      },
    });
    await prisma.appointment.create({
      data: {
        reference: 'PREV01',
        slotId: earlierSlot.id,
        patientId: patientUser.id,
        guestName: 'Amin Ahmed',
        guestPhone: patientUser.phone!,
        visitType: 'first',
        status: 'completed',
        paymentStatus: 'paid',
        fee: 1000,
      },
    });

    expect(
      await feeFor(docProfile, 'followup', { patient: patientUser, appointmentDate: futureDate })
    ).toBe(800);
    const booked = await createAppointment({
      actor: patientUser,
      slotId: slotOneId,
      patientId: patientUser.id,
      visitType: 'followup',
      source: 'web',
    });
    expect(Number(booked.fee)).toBe(800);
  });

  it('handles doctor full-refund cancellation and patient snapshot cancellation penalty + proportional revenue shares', async () => {
    const booked = await createAppointment({
      actor: patientUser,
      slotId: slotOneId,
      patientId: patientUser.id,
      visitType: 'first',
      source: 'web',
    });
    await recordCashPayment(booked.id, receptionUser);
    await cancelAppointment(booked.id, doctorUser, {
      byDoctor: true,
      reason: 'Doctor unavailable',
    });

    const refReq = await prisma.refundRequest.findUniqueOrThrow({
      where: { appointmentId: booked.id },
    });
    expect(Number(refReq.amount)).toBe(1000);
    expect(refReq.requestedById).toBeNull();
    await expect(approveRefund(refReq.id, receptionUser)).rejects.toThrow(/administrator/i);
    await approveRefund(refReq.id, adminUser);
    await finalizeCashRefund(refReq.id, receptionUser);
    const afterFull = await prisma.appointment.findUniqueOrThrow({ where: { id: booked.id } });
    expect(afterFull.paymentStatus).toBe('refunded');

    // Second booking: patient cancels after doctor increases cancel fee to 90% -> uses 15% snapshot
    const slotExtra = await prisma.appointmentSlot.create({
      data: {
        doctorId: docProfile.id,
        date: addDaysDate(futureDate, 1),
        startTime: parseTimeStr('16:00')!,
        endTime: parseTimeStr('16:30')!,
        capacity: 2,
      },
    });
    const booked2 = await createAppointment({
      actor: patientUser,
      slotId: slotExtra.id,
      patientId: patientUser.id,
      visitType: 'first',
      source: 'web',
    });
    await recordCashPayment(booked2.id, receptionUser);
    await prisma.doctorProfile.update({
      where: { id: docProfile.id },
      data: { cancelFeeValue: 90 },
    });
    const patientCancel = await request(app).post(`/api/appointments/${booked2.id}/cancel`).set('Authorization', `Bearer ${patientToken}`);
    expect(patientCancel.status).toBe(403);
    await cancelAppointment(booked2.id, adminUser, { reason: 'Patient requested cancellation' });

    const refReq2 = await prisma.refundRequest.findUniqueOrThrow({
      where: { appointmentId: booked2.id },
    });
    expect(Number(refReq2.amount)).toBe(850);
    await approveRefund(refReq2.id, adminUser);
    await finalizeCashRefund(refReq2.id, receptionUser);

    const shares = await collectedRevenueShares([booked2]);
    expect(shares.hospital + shares.doctor).toBe(150);
    expect(shares.hospital).toBe(15);
    expect(shares.doctor).toBe(135);
  });

  it('enforces cross-role login portal guard and username/phone/email login', async () => {
    const res1 = await request(app)
      .post('/api/auth/login')
      .send({ identifier: patientUser.phone, password: 'securePatient123!', portal: 'staff' });
    expect(res1.status).toBe(403);
    expect(res1.body.error).toContain('patient account');

    const res2 = await request(app)
      .post('/api/auth/login')
      .send({ identifier: doctorUser.username, password: 'secureDoctor123!', portal: 'patient' });
    expect(res2.status).toBe(403);
    expect(res2.body.error).toContain('staff account');

    for (const id of [patientUser.username, patientUser.phone!, patientUser.email]) {
      const ok = await request(app)
        .post('/api/auth/login')
        .send({ identifier: id, password: 'securePatient123!', portal: 'patient' });
      expect(ok.status).toBe(200);
    }
  });

  it('shows and searches employee emails for doctors and receptionists', async () => {
    for (const token of [doctorToken, receptionToken]) {
      const roster = await request(app)
        .get('/api/staff')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(roster.body.staff).toEqual(expect.arrayContaining([
        expect.objectContaining({ email: doctorUser.email }),
        expect.objectContaining({ email: receptionUser.email }),
      ]));
      expect(roster.body.staff.every((member: { role: string }) => member.role !== 'patient')).toBe(true);

      const matches = await request(app)
        .get('/api/staff')
        .query({ role: 'doctor', q: doctorUser.email })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(matches.body.staff).toEqual([expect.objectContaining({ email: doctorUser.email })]);
    }
  });

  it('auto-generates a unique patient username when omitted and provides live username conflict checking', async () => {
    const payload = {
      full_name: 'Test User',
      gender: 'female',
      username: '',
      phone: '01633333333',
      dob: '1992-05-10',
      email: 'testuser@example.com',
      password1: 'SecureTest123!',
      password2: 'SecureTest123!',
    };
    const autoReg = await request(app).post('/api/auth/register').send({
      ...payload,
      phone: '01633333334',
      email: '',
    });
    expect(autoReg.status).toBe(201);
    expect(autoReg.body.user.username).toMatch(/^patient\d+$/);

    for (const username of ['1234', 'bad_username', 'test.unique']) {
      await request(app)
        .post('/api/auth/register')
        .send({ ...payload, username })
        .expect(400);
    }

    const reg = await request(app).post('/api/auth/register').send({ ...payload, username: '12345' }).expect(201);
    const equivalentPhone = await request(app).post('/api/auth/register').send({ ...payload, username: 'second', email: '', phone: '+880 1633-333333' });
    expect(equivalentPhone.status).toBe(400);
    expect(reg.body.user.username).toBe('12345');

    const emptyCheck = await request(app).get('/api/auth/check-username?username=');
    expect(emptyCheck.body.status).toBe('empty');

    const badCharCheck = await request(app).get('/api/auth/check-username?username=dr_invalid');
    expect(badCharCheck.body.status).toBe('invalid');

    const patientDotCheck = await request(app)
      .get('/api/auth/check-username')
      .query({ username: 'test.unique', patient_creation: true });
    expect(patientDotCheck.body.status).toBe('invalid');

    const conflictCheck = await request(app).get(
      `/api/auth/check-username?username=${doctorUser.username}`
    );
    expect(conflictCheck.body.status).toBe('conflict');

    const selfCheck = await request(app).get(
      `/api/auth/check-username?username=${doctorUser.username}&exclude_id=${doctorUser.id}`
    );
    expect(selfCheck.body.status).toBe('available');

    const okCheck = await request(app).get('/api/auth/check-username?username=dr.unique.999');
    expect(okCheck.body.status).toBe('available');

    const createPatient = (phone: string, username?: string) =>
      request(app)
        .post('/api/patients')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'New Patient', phone, username, new_password: payload.password1 });

    await createPatient('01633333335', 'abcd').expect(400);
    await createPatient('01633333335', 'ab.cd').expect(400);
    await createPatient('01633333335', '12345').expect(400);

    const autoAdmin = await createPatient('01633333335').expect(201);
    expect(autoAdmin.body.patient.username).toMatch(/^patient\d+$/);
    expect(autoAdmin.body.patient.username).not.toBe(autoReg.body.user.username);

    const customAdmin = await createPatient('01633333336', 'User7').expect(201);
    expect(customAdmin.body.patient.username).toBe('User7');
    await createPatient('01633333337', 'user7').expect(400);
  });

  it('blocks deactivated staff and revokes blocked or reset sessions', async () => {
    const account = Number(doctorUser.id);
    const admin = `Bearer ${adminToken}`;
    await request(app).post(`/api/staff/${account}/toggle-active`).set('Authorization', admin).expect(200);
    await request(app).get('/api/appointments').set('Authorization', `Bearer ${doctorToken}`).expect(401);
    await request(app).get('/api/complaints').set('Authorization', `Bearer ${doctorToken}`).expect(401);
    await request(app).post('/api/auth/login').send({ identifier: doctorUser.username, password: 'secureDoctor123!', portal: 'staff' }).expect(401);
    await request(app).put(`/api/staff/${account}/login-permission`).set('Authorization', admin).send({ login_allowed: true }).expect(400);
    const inactive = await request(app).get('/api/catalog/doctors').expect(200);
    expect(inactive.body.doctors.some((doctor: { user_id: number }) => doctor.user_id === account)).toBe(false);
    await request(app).post(`/api/staff/${account}/toggle-active`).set('Authorization', admin).expect(200);
    await request(app).get('/api/auth/me').set('Authorization', `Bearer ${doctorToken}`).expect(401);
    const reenabled = await request(app).post('/api/auth/login').send({ identifier: doctorUser.username, password: 'secureDoctor123!', portal: 'staff' }).expect(200);
    await request(app).put(`/api/staff/${account}`).set('Authorization', admin).send({ new_password: 'UpdatedDoctor789!' }).expect(200);
    await request(app).get('/api/auth/me').set('Authorization', `Bearer ${reenabled.body.token}`).expect(401);
    await request(app).post('/api/auth/login').send({ identifier: doctorUser.username, password: 'UpdatedDoctor789!', portal: 'staff' }).expect(200);
  });

  it('prevents patients and unassigned doctors from viewing another appointment', async () => {
    const app1 = await createAppointment({
      actor: patientUser,
      slotId: slotOneId,
      patientId: patientUser.id,
      visitType: 'first',
      source: 'web',
    });

    const r1 = await request(app)
      .get(`/api/appointments/${app1.id}`)
      .set('Authorization', `Bearer ${otherPatientToken}`);
    expect(r1.status).toBe(404);

    const r2 = await request(app)
      .get(`/api/appointments/${app1.id}`)
      .set('Authorization', `Bearer ${otherDoctorToken}`);
    expect(r2.status).toBe(404);
  });

  it('rejects cash payment after deadline expires', async () => {
    await prisma.doctorProfile.update({
      where: { id: docProfile.id },
      data: { paymentPolicy: 'within' },
    });
    const booked = await createAppointment({
      actor: patientUser,
      slotId: slotOneId,
      patientId: patientUser.id,
      visitType: 'first',
      source: 'web',
    });
    await prisma.appointment.update({
      where: { id: booked.id },
      data: { paymentDueAt: new Date(Date.now() - 60_000) },
    });

    await expect(recordCashPayment(booked.id, receptionUser)).rejects.toThrow(/deadline/i);
  });

  it('handles appointment quick-update permissions, fee tiers, and cash collection', async () => {
    const booked = await createAppointment({
      actor: patientUser,
      slotId: slotOneId,
      patientId: patientUser.id,
      visitType: 'first',
      source: 'web',
    });

    const r1 = await request(app)
      .post(`/api/appointments/${booked.id}/quick-update`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ fee: 800 });
    expect(r1.status).toBe(200);
    expect(Number(r1.body.fee)).toBe(800);
    expect(r1.body.status).toBe(booked.status);

    const r2 = await request(app)
      .post(`/api/appointments/${booked.id}/quick-update`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({ visit_type: 'report', collect_cash: '1' });
    expect(r2.status).toBe(403);
    const doctorCollect = await request(app).post(`/api/appointments/${booked.id}/collect`).set('Authorization', `Bearer ${doctorToken}`);
    expect(doctorCollect.status).toBe(403);
    const collected = await request(app).post(`/api/appointments/${booked.id}/collect`).set('Authorization', `Bearer ${receptionToken}`);
    expect(collected.status).toBe(200);
    const paidEdit = await request(app).post(`/api/appointments/${booked.id}/quick-update`).set('Authorization', `Bearer ${doctorToken}`).send({ visit_type: 'report' });
    expect(paidEdit.status).toBe(409);

    const otherAppt = await createAppointment({
      actor: adminUser,
      slotId: slotTwoId,
      patientId: null,
      name: 'Other Patient',
      phone: otherPatientUser.phone!,
      visitType: 'first',
      source: 'desk',
    });
    const r3 = await request(app)
      .post(`/api/appointments/${otherAppt.id}/quick-update`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({ visit_type: 'followup' });
    expect(r3.status).toBe(404);
  });

  it('enforces Excel export permission and escapes formula injection payloads', async () => {
    await createAppointment({
      actor: receptionUser,
      slotId: slotOneId,
      patientId: null,
      name: '=2+2',
      phone: '01744444444',
      source: 'phone',
    });

    const recAttempt = await request(app)
      .get('/api/reports/excel')
      .set('Authorization', `Bearer ${receptionToken}`);
    expect(recAttempt.status).toBe(403);

    const from = dateToIso(localTodayDate());
    const to = dateToIso(futureDate);
    const adminExport = await request(app)
      .get(`/api/reports/excel?from=${from}&to=${to}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(adminExport.status).toBe(200);
    expect(adminExport.headers['content-type']).toContain('spreadsheetml.sheet');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(adminExport.body);
    const sheet = wb.getWorksheet('Appointments')!;
    expect(sheet.getCell(2, 6).value).toBe("'=2+2");
  });

  it('supports public doctor directory, semantic slug resolution, and hides empty departments from public', async () => {
    await prisma.department.create({
      data: { name: 'Orthopedics Empty', slug: 'orthopedics-empty', isActive: true },
    });

    const homeRes = await request(app).get('/api/catalog/home');
    expect(homeRes.status).toBe(200);
    expect(homeRes.body.departments.map((d: { name: string }) => d.name)).not.toContain(
      'Orthopedics Empty'
    );

    const dirRes = await request(app).get('/api/catalog/doctors');
    expect(dirRes.status).toBe(200);
    expect(dirRes.body.departments.map((d: { name: string }) => d.name)).not.toContain(
      'Orthopedics Empty'
    );

    const publicDeptRes = await request(app).get('/api/catalog/departments');
    expect(publicDeptRes.status).toBe(200);
    expect(publicDeptRes.body.departments.map((d: { name: string }) => d.name)).not.toContain(
      'Orthopedics Empty'
    );

    const allDeptRes = await request(app)
      .get('/api/catalog/departments')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(allDeptRes.status).toBe(200);
    expect(allDeptRes.body.departments.map((d: { name: string }) => d.name)).toContain(
      'Orthopedics Empty'
    );

    const slugRes = await request(app).get(`/api/catalog/doctors/${doctorUser.username}`);
    expect(slugRes.status).toBe(200);
    expect(slugRes.body.doctor.id).toBe(Number(docProfile.id));

    const pkRes = await request(app).get(`/api/catalog/doctors/${docProfile.id}`);
    expect(pkRes.status).toBe(200);
  });

  it('supports 3-step complaint lifecycle, role scoping, bulk update, and file attachments', async () => {
    const createRes = await request(app)
      .post('/api/complaints')
      .set('Authorization', `Bearer ${patientToken}`)
      .field('category', 'support')
      .field('subject', 'Inquiry about report collection')
      .field('message', 'When can I collect my cardiology ECG report?')
      .attach('attachment', Buffer.from('%PDF-1.4 test document'), 'test_ecg_report.pdf');
    expect(createRes.status).toBe(201);
    const ticket = createRes.body.complaint;
    expect(ticket.status).toBe('submitted');
    expect(ticket.status_step).toBe(1);
    expect(ticket.display_code).toMatch(/^[A-Z0-9]{6}$/);
    expect(ticket.attachment).toBe(`/complaints/${ticket.id}/attachments/original`);
    expect((await request(app).get(`/api${ticket.attachment}`).set('Authorization', `Bearer ${otherPatientToken}`)).status).toBe(403);
    expect((await request(app).get(`/api${ticket.attachment}`).set('Authorization', `Bearer ${patientToken}`)).status).toBe(200);

    const updateRes = await request(app)
      .put(`/api/complaints/${ticket.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .field('status', 'resolved')
      .field('response', 'Report ready at reception desk.');
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.complaint.status).toBe('resolved');
    expect(updateRes.body.complaint.status_step).toBe(3);

    const bulkRes = await request(app)
      .post('/api/complaints/bulk')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ selected_complaints: [ticket.id], bulk_status: 'reviewing' });
    expect(bulkRes.status).toBe(200);
    expect(bulkRes.body.updated).toBe(1);

  });

  it('supports admin doctor onboarding, room management, and safe room deletion', async () => {
    const roomRes = await request(app)
      .post('/api/catalog/chambers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ room_number: 'Room 505', description: '5th Floor, Outpatient Clinic Note' });
    expect(roomRes.status).toBe(201);
    const roomId = roomRes.body.chamber.id;

    const newDocRes = await request(app)
      .post('/api/staff')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        role: 'doctor',
        first_name: 'New',
        last_name: 'Doctor',
        username: 'new.doctor',
        dob: '1984-10-19',
        registration_number: 'A-182371',
        email: 'new.doctor@example.org',
        phone: '01855555555',
        is_active: true,
        new_password: 'AnUniquePassword123!',
        department: Number(deptId),
        assigned_receptionist: Number(receptionUser.id),
        chamber: roomId,
        consultation_days: ['0', '2', '4'],
        consultation_start_time: '18:00',
        consultation_end_time: '20:00',
      });
    expect(newDocRes.status).toBe(201);

    const delRoom = await request(app)
      .delete(`/api/catalog/chambers/${roomId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRoom.status).toBe(200);

    const docAfter = await prisma.doctorProfile.findFirstOrThrow({
      where: { user: { username: 'new.doctor' } },
    });
    expect(docAfter.chamberId).toBeNull();
    expect(docAfter.roomNumber).toBe('');
  });

  it('preserves guest age, links verified historical bookings, and scopes support conversations', async () => {
    const phone = '01315550000';
    const dob = new Date('2000-01-01T00:00:00.000Z');
    const age = new Date().getUTCFullYear() - dob.getUTCFullYear();
    const desk = await request(app).post('/api/appointments').set('Authorization', `Bearer ${receptionToken}`).send({
      slot_id: Number(slotOneId), name: 'Guest Example', phone, age, gender: 'female', visit_type: 'first', payment_method: 'cash',
    }).expect(201);
    const guestId = BigInt(desk.body.appointment.id);
    const saved = await prisma.appointment.findUniqueOrThrow({ where: { id: guestId } });
    expect(saved).toMatchObject({ patientId: null, guestAge: age, guestDob: null });
    const registration = await request(app).post('/api/auth/register').send({
      full_name: 'Guest Example', username: 'guestverify', phone, dob: '2000-01-01', gender: 'female', password1: 'StrongGuest123!', password2: 'StrongGuest123!',
    }).expect(201);
    const account = BigInt(registration.body.user.id);
    const authorization = `Bearer ${registration.body.token}`;
    await request(app).get(`/api/appointments/${guestId}`).set('Authorization', authorization).expect(200);
    const code = '123456';
    await prisma.phoneChallenge.create({ data: { userId: account, phone, codeHash: crypto.createHmac('sha256', env.jwtSecret).update(`${account}:${phone}:${code}`).digest('hex'), sentAt: new Date(), expiresAt: new Date(Date.now() + 60_000) } });
    await request(app).post('/api/auth/phone/verify').set('Authorization', authorization).send({ code: '999999' }).expect(400);
    const verification = await request(app).post('/api/auth/phone/verify').set('Authorization', authorization).send({ code }).expect(200);
    expect(verification.body.linked).toBe(0);
    await request(app).get(`/api/appointments/${guestId}`).set('Authorization', authorization).expect(200);
    await request(app).get(`/api/appointments/${guestId}`).set('Authorization', `Bearer ${otherPatientToken}`).expect(404);
    const ticket = await request(app).post('/api/complaints').set('Authorization', `Bearer ${receptionToken}`).send({ subject: 'Schedule assistance', message: 'Please check the morning schedule.', category: 'assistance', recipient_id: Number(doctorUser.id) }).expect(201);
    const id = ticket.body.complaint.id;
    await request(app).get(`/api/complaints/${id}`).set('Authorization', `Bearer ${otherDoctorToken}`).expect(403);
    await request(app).post(`/api/complaints/${id}/reply`).set('Authorization', `Bearer ${doctorToken}`).send({ message: 'The schedule has been checked.' }).expect(200);
  });

  it('applies opening and payment cutoffs and preserves booked consultation times after recurring edits', async () => {
    const doctorId = Number(docProfile.id);
    await request(app).put(`/api/staff/doctor/${doctorId}/rules`).set('Authorization', `Bearer ${doctorToken}`).send({ booking_window_hours: 24, payment_deadline_hours: 24, payment_policy: 'within' }).expect(400);
    await request(app).put(`/api/staff/doctor/${doctorId}/rules`).set('Authorization', `Bearer ${doctorToken}`).send({ booking_window_hours: 720, payment_deadline_hours: 4, payment_policy: 'within' }).expect(200);
    const week = await request(app).post(`/api/catalog/schedules/weekly/${doctorId}`).set('Authorization', `Bearer ${doctorToken}`).send({ weekday: 5, start_time: '09:00', end_time: '10:00' }).expect(201);
    await request(app).post(`/api/catalog/schedules/weekly/${doctorId}`).set('Authorization', `Bearer ${doctorToken}`).send({ weekday: 5, start_time: '09:30', end_time: '10:30' }).expect(409);
    const slot = await prisma.appointmentSlot.findFirstOrThrow({ where: { doctorId: docProfile.id, templateId: BigInt(week.body.weekly.id), date: { gte: addDaysDate(localTodayDate(), 1), lte: addDaysDate(localTodayDate(), 14) } } });
    const rules = `/api/staff/doctor/${doctorId}/rules`;
    const slotDetail = `/api/catalog/slots/${slot.id}`;
    await request(app).put(rules).set('Authorization', `Bearer ${otherDoctorToken}`).send({ is_available: false }).expect(403);
    await request(app).put(rules).set('Authorization', `Bearer ${doctorToken}`).send({ is_available: false }).expect(200);
    await request(app).get(slotDetail).set('Authorization', `Bearer ${patientToken}`).expect(404);
    await request(app).put(rules).set('Authorization', `Bearer ${doctorToken}`).send({ is_available: true, initial_fee: 1450, accepted_payment_methods: ['online'] }).expect(200);
    const preview = await request(app).get(slotDetail).set('Authorization', `Bearer ${patientToken}`).expect(200);
    expect(preview.body.eligible_visit_types).toEqual(['first']);
    const makeBooking = () => request(app).post('/api/appointments').set('Authorization', `Bearer ${patientToken}`)
      .send({ slot_id: Number(slot.id), visit_type: 'first', payment_method: 'cash' });
    await makeBooking().expect(400);
    await request(app).put(rules).set('Authorization', `Bearer ${doctorToken}`).send({ accepted_payment_methods: ['cash'] }).expect(200);
    const booked = await makeBooking().expect(201);
    expect(booked.body.appointment.fee).toBe(1450);
    expect(booked.body.appointment.status).toBe('pending');
    expect(booked.body.appointment.payment_due_at).toBe(new Date(+localStartUtc(slot.date, slot.startTime) - 4 * 3600_000).toISOString());
    await request(app).put(`/api/catalog/schedules/weekly/${doctorId}/${week.body.weekly.id}`).set('Authorization', `Bearer ${doctorToken}`).send({ weekday: 5, start_time: '10:30', end_time: '11:30' }).expect(200);
    const detail = await request(app).get(`/api/appointments/${booked.body.appointment.id}`).set('Authorization', `Bearer ${patientToken}`).expect(200);
    expect(detail.body.appointment.slot.start_time).toBe('09:00');
    expect((await prisma.appointmentSlot.findUniqueOrThrow({ where: { id: slot.id } })).isOpen).toBe(false);
  });

  it('reconciles refunds on transaction dates independently of consultation dates', async () => {
    const appt = await createAppointment({ actor: patientUser, slotId: slotOneId, patientId: patientUser.id });
    await recordCashPayment(appt.id, receptionUser);
    await cancelAppointment(appt.id, adminUser, { reason: 'Patient requested cancellation' });
    const refund = await prisma.refundRequest.findUniqueOrThrow({ where: { appointmentId: appt.id } });
    await approveRefund(refund.id, adminUser);
    await request(app).post(`/api/refunds/${refund.id}/cash`).set('Authorization', `Bearer ${receptionToken}`).send({ transaction_reference: 'REFUND-001' }).expect(200);
    const [charge, payout] = await Promise.all([
      prisma.paymentTransaction.findFirstOrThrow({ where: { appointmentId: appt.id, kind: 'charge' } }),
      prisma.paymentTransaction.findFirstOrThrow({ where: { appointmentId: appt.id, kind: 'refund' } }),
    ]);
    expect(payout.refundReference).toBe('REFUND-001');
    const earlier = addDaysDate(localTodayDate(), -2);
    await prisma.paymentTransaction.update({ where: { id: charge.id }, data: { processedAt: earlier } });
    const response = await request(app).get(`/api/reports?from=${dateToIso(earlier)}&to=${dateToIso(localTodayDate())}`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(response.body.appointments).toHaveLength(0);
    expect(response.body.report).toMatchObject({ collected: 1000, refunded: 850, net: 150, hospital_cut: 15, doctor_cut: 135 });
    await request(app).get('/api/payments').set('Authorization', `Bearer ${otherPatientToken}`).expect(200).expect(({ body }) => expect(body.rows).toHaveLength(0));
  });

  it('routes rescheduling requests without moving appointments until authorized', async () => {
    const appt = await createAppointment({ actor: patientUser, slotId: slotOneId, patientId: patientUser.id });
    const patientAuth = `Bearer ${patientToken}`;
    const receptionistAuth = `Bearer ${receptionToken}`;
    const newSlot = await prisma.appointmentSlot.create({ data: { doctorId: docProfile.id, date: addDaysDate(futureDate, 1), startTime: parseTimeStr('11:00')!, endTime: parseTimeStr('12:00')!, capacity: 5 } });
    const reschedule = `/api/appointments/${appt.id}/reschedule`;
    await request(app).put(reschedule).set('Authorization', patientAuth).send({ slot_id: Number(newSlot.id) }).expect(403);
    await request(app).put(reschedule).set('Authorization', receptionistAuth).send({ slot_id: Number(newSlot.id) }).expect(403);
    const payload = { appointment_id: Number(appt.id), subject: 'Move my consultation', category: 'reschedule', message: 'Please move my visit to the next available morning.' };
    const first = await request(app).post('/api/complaints').set('Authorization', patientAuth).send(payload).expect(201);
    const repeated = await request(app).post('/api/complaints').set('Authorization', patientAuth).send(payload).expect(201);
    expect(repeated.body.complaint.id).toBe(first.body.complaint.id);
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } })).slotId).toBe(slotOneId);
    const ticket = `/api/complaints/${first.body.complaint.id}`;
    await request(app).put(ticket).set('Authorization', `Bearer ${adminToken}`).send({ status: 'approved', recipient_id: Number(receptionUser.id) }).expect(200);
    const moved = await request(app).put(reschedule).set('Authorization', receptionistAuth).send({ slot_id: Number(newSlot.id) }).expect(200);
    expect(moved.body.appointment.reference).toBe(appt.reference);
    expect(moved.body.appointment.slot_id).toBe(Number(newSlot.id));
    await request(app).get(ticket).set('Authorization', patientAuth).expect(200).expect(({ body }) => expect(body.complaint.status).toBe('resolved'));
    const method = `/api/appointments/${appt.id}/payment-method`;
    await request(app).put(method).set('Authorization', `Bearer ${otherPatientToken}`).send({ payment_method: 'online' }).expect(404);
    await request(app).put(method).set('Authorization', patientAuth).send({ payment_method: 'online' }).expect(200).expect(({ body }) => expect(body.appointment.payment_method).toBe('online'));
  });

  it('requires a trusted gateway status before releasing checkout and verifies callbacks idempotently', async () => {
    const appt = await createAppointment({ actor: patientUser, slotId: slotOneId, patientId: patientUser.id, paymentMethod: 'online' });
    const transaction = await prisma.paymentTransaction.create({ data: {
      appointmentId: appt.id, method: 'online', kind: 'charge', status: 'initiated', amount: appt.fee,
      externalId: 'GHCHECKOUT001', gatewaySessionKey: 'fake-session-key',
    } });
    const backup = [env.sslcommerzStoreId, env.sslcommerzStorePassword];
    env.sslcommerzStoreId = 'fixture';
    env.sslcommerzStorePassword = 'fixture';
    let status = 'PENDING';
    const gateway = vi.fn(async () => Response.json({ APIConnect: 'DONE', tran_id: transaction.externalId, status }));
    vi.stubGlobal('fetch', gateway);
    try {
      const method = `/api/appointments/${appt.id}/payment-method`;
      const auth = `Bearer ${patientToken}`;
      await request(app).post('/payments/callback/cancel').send({ tran_id: transaction.externalId, status: 'CANCELLED' }).expect(302);
      expect((await prisma.paymentTransaction.findUniqueOrThrow({ where: { id: transaction.id } })).status).toBe('initiated');
      await request(app).put(method).set('Authorization', auth).send({ payment_method: 'cash' }).expect(409);
      status = 'CANCELLED';
      await request(app).put(method).set('Authorization', auth).send({ payment_method: 'cash' }).expect(200);
      expect((await prisma.paymentTransaction.findUniqueOrThrow({ where: { id: transaction.id } })).status).toBe('failed');

      await request(app).put(method).set('Authorization', auth).send({ payment_method: 'online' }).expect(200);
      await prisma.paymentTransaction.create({ data: { appointmentId: appt.id, method: 'online', kind: 'charge', status: 'initiated', amount: appt.fee, externalId: 'GHCHECKOUT002' } });
      gateway.mockImplementation(async () => Response.json({ status: 'VALID', currency: 'BDT', tran_id: 'GHCHECKOUT002', amount: String(appt.fee) }));
      for (let i = 0; i < 2; i++) await request(app).post('/payments/callback/ipn').send({ val_id: 'fixture-validation' }).expect(200);
      expect(await prisma.paymentTransaction.count({ where: { appointmentId: appt.id, kind: 'charge', status: 'verified' } })).toBe(1);
    } finally {
      [env.sslcommerzStoreId, env.sslcommerzStorePassword] = backup;
      vi.unstubAllGlobals();
    }
  });
  it('deducts a monthly commission from settled payments and reports actual admin dashboard totals', async () => {
    const auth = `Bearer ${adminToken}`;
    await request(app).put(`/api/staff/${doctorUser.id}`).set('Authorization', auth)
      .send({ hospital_share_mode: 'monthly', hospital_share_value: 1250 }).expect(200);
    const secondSlot = await prisma.appointmentSlot.create({ data: {
      doctorId: docProfile.id, date: futureDate,
      startTime: parseTimeStr('16:00')!, endTime: parseTimeStr('17:00')!, capacity: 2,
    } });
    const first = await createAppointment({ actor: patientUser, slotId: slotOneId, patientId: patientUser.id });
    const second = await createAppointment({ actor: otherPatientUser, slotId: secondSlot.id, patientId: otherPatientUser.id });
    expect(Number(first.hospitalCut)).toBe(0);
    expect(Number((await recordCashPayment(first.id, receptionUser)).hospitalCut)).toBe(1000);
    expect(Number((await recordCashPayment(second.id, receptionUser)).hospitalCut)).toBe(250);
    await createAppointment({ actor: patientUser, slotId: secondSlot.id, patientId: patientUser.id });
    await prisma.appointmentSlot.update({ where: { id: slotOneId }, data: { date: localTodayDate() } });
    const dashboard = await request(app).get('/api/dashboard').set('Authorization', auth).expect(200);
    expect(dashboard.body.counts).toEqual({ today: 1, total: 3, paid: 2, unpaid: 1, revenue_today: 1250, revenue_7_days: 1250, revenue_30_days: 1250 });
    expect(dashboard.body.today_appointments.map((row: {id: number}) => row.id)).toEqual([Number(first.id)]);
    const filtered = await request(app).get('/api/appointments?payment=paid&payment_method=cash&visit_type=first').set('Authorization', auth).expect(200);
    expect(filtered.body.total).toBe(2);
  });

  it('manages multiple weekly sessions in one staff update and retains an existing appointment', async () => {
    const template = await prisma.weeklyAvailability.findFirstOrThrow({ where: { doctorId: docProfile.id } });
    await prisma.appointmentSlot.update({ where: { id: slotOneId }, data: { templateId: template.id } });
    const booked = await createAppointment({ actor: patientUser, slotId: slotOneId, patientId: patientUser.id });
    const auth = `Bearer ${adminToken}`;
    const schedule_rules = [{ weekday: template.weekday, start_time: '17:00', end_time: '18:00' }, { weekday: template.weekday, start_time: '18:00', end_time: '19:00' }];
    await request(app).put(`/api/staff/${doctorUser.id}`).set('Authorization', auth).send({ schedule_rules }).expect(200);
    const prior = await prisma.appointmentSlot.findUniqueOrThrow({ where: { id: slotOneId } });
    expect(prior.isOpen).toBe(false);
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: booked.id } })).slotId).toBe(slotOneId);
    expect(await prisma.weeklyAvailability.count({ where: { doctorId: docProfile.id, active: true } })).toBe(2);
  });

  it('synchronizes session capacity across doctor, admin, and patient booking without moving existing visits', async () => {
    const doctorId = String(docProfile.id);
    const endpoint = `/api/catalog/schedules/weekly/${doctorId}`;
    const week = { weekday: 5, start_time: '09:00', end_time: '13:00', minutes_per_patient: 10, capacity: 30 };
    await request(app).post(endpoint).set('Authorization', `Bearer ${doctorToken}`).send(week).expect(400);
    await request(app).post(endpoint).set('Authorization', `Bearer ${receptionToken}`).send(week).expect(403);
    const created = await request(app).post(endpoint).set('Authorization', `Bearer ${doctorToken}`)
      .send({ ...week, end_time: '14:00' }).expect(201);
    expect(created.body.weekly).toMatchObject({ minutes_per_patient: 10, capacity: 30, end_time: '14:00' });
    const id = created.body.weekly.id;
    const slot = await prisma.appointmentSlot.findFirstOrThrow({
      where: { templateId: BigInt(id), date: { gte: addDaysDate(localTodayDate(), 2) } }, orderBy: { date: 'asc' },
    });
    const booked = await createAppointment({ actor: patientUser, slotId: slot.id });
    const publicDoctor = () => request(app).get(`/api/catalog/doctors/${doctorId}`).expect(200);
    const publicSlot = async () => (await publicDoctor()).body.upcoming_slots.find((item: { id: number }) => item.id === Number(slot.id));
    expect((await publicSlot()).visible_remaining).toBe(29);
    expect((await publicDoctor()).body.weekly_schedules.every((item: { capacity?: number }) => item.capacity === undefined)).toBe(true);
    const admin = await request(app).get(`/api/staff/${doctorUser.id}`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    const rules = admin.body.member.doctor_profile.weekly as Array<{ id: number; capacity: number; minutes_per_patient: number | null }>;
    expect(rules.find((item) => item.id === id)).toMatchObject({ capacity: 30, minutes_per_patient: 10 });
    await request(app).put(`/api/staff/${doctorUser.id}`).set('Authorization', `Bearer ${adminToken}`)
      .send({ schedule_rules: rules.map((rule) => rule.id === id ? { ...rule, capacity: 1 } : rule) }).expect(200);
    expect(await publicSlot()).toMatchObject({ is_full: true, visible_remaining: 0, booking_open: false });
    await request(app).post('/api/appointments').set('Authorization', `Bearer ${otherPatientToken}`)
      .send({ slot_id: String(slot.id) }).expect(400);

    await request(app).put(`${endpoint}/${id}`).set('Authorization', `Bearer ${doctorToken}`)
      .send({ ...week, end_time: '14:00', minutes_per_patient: null }).expect(200);
    const hidden = await publicSlot();
    expect(hidden.is_full).toBe(false);
    expect(hidden.visible_remaining).toBeUndefined();
    expect(hidden.capacity).toBeUndefined();
    const preserved = await prisma.appointment.findUniqueOrThrow({ where: { id: booked.id }, include: { slot: true } });
    expect(preserved.slot.id).toBe(slot.id);
    expect(preserved.slot.endTime).toEqual(slot.endTime);
  });

  it('migrates legacy weekly queues to unlimited while preserving bookings and standalone sessions', async () => {
    const [rule, legacySlot] = await Promise.all([
      prisma.weeklyAvailability.findFirstOrThrow({ where: { doctorId: docProfile.id } }),
      prisma.appointmentSlot.findUniqueOrThrow({ where: { id: slotOneId } }),
    ]);
    await prisma.weeklyAvailability.update({ where: { id: rule.id }, data: { unlimited: false } });
    await prisma.appointmentSlot.update({ where: { id: legacySlot.id }, data: { templateId: rule.id } });
    const booking = await createAppointment({ actor: patientUser, slotId: legacySlot.id });
    const history = await prisma.appointmentSlot.create({ data: {
      doctorId: rule.doctorId, templateId: rule.id, date: addDaysDate(legacySlot.date, -14),
      startTime: rule.startTime, endTime: rule.endTime, capacity: 1,
    } });
    await ensureDatabaseSchema();
    await ensureDatabaseSchema();
    expect(await prisma.weeklyAvailability.findUniqueOrThrow({ where: { id: rule.id } })).toMatchObject({ unlimited: true });
    expect(await prisma.appointmentSlot.findUniqueOrThrow({ where: { id: legacySlot.id } })).toMatchObject({ unlimited: true });
    expect(await prisma.appointmentSlot.findUniqueOrThrow({ where: { id: history.id } })).toMatchObject({ unlimited: false });
    expect(await prisma.appointmentSlot.findUniqueOrThrow({ where: { id: slotTwoId } })).toMatchObject({ unlimited: false });
    expect(await prisma.appointment.findUniqueOrThrow({ where: { id: booking.id } })).toMatchObject({
      slotId: legacySlot.id, serialNumber: 1, consultationTime: null,
    });
    expect(await createAppointment({ actor: otherPatientUser, slotId: legacySlot.id }))
      .toMatchObject({ serialNumber: 2, consultationTime: null });
    const schedule = `/api/catalog/schedules/weekly/${docProfile.id}/${rule.id}`;
    const extended = { weekday: rule.weekday, start_time: '15:00', end_time: '15:45', capacity: 3, minutes_per_patient: 15 };
    const save = (booking_mode: string) => request(app).put(schedule)
      .set('Authorization', `Bearer ${doctorToken}`).send({ ...extended, booking_mode });
    await save('default').expect(400);
    await save('limited').expect(200);
    expect(await prisma.appointmentSlot.findUniqueOrThrow({ where: { id: legacySlot.id } })).toMatchObject({
      isOpen: true, unlimited: false, minutesPerPatient: 15, endTime: parseTimeStr('15:45'),
    });
  });

  it('assigns exact intervals to patient and desk bookings while unlimited sessions keep queue-only bookings', async () => {
    const doctorId = String(docProfile.id);
    const endpoint = `/api/catalog/schedules/weekly/${doctorId}`;
    const limited = { weekday: 5, start_time: '09:00', end_time: '09:15', booking_mode: 'limited', capacity: 3, minutes_per_patient: 5 };
    const created = await request(app).post(endpoint).set('Authorization', `Bearer ${doctorToken}`).send(limited).expect(201);
    const ruleId = created.body.weekly.id;
    const session = await prisma.appointmentSlot.findFirstOrThrow({
      where: { templateId: BigInt(ruleId), date: { gte: addDaysDate(localTodayDate(), 2) } }, orderBy: { date: 'asc' },
    });
    const slot = String(session.id);
    const day = dateToIso(session.date);
    const bookPatient = (token: string) => request(app).post('/api/appointments')
      .set('Authorization', `Bearer ${token}`).send({ slot_id: slot });
    const bookAtDesk = (phone: string) => request(app).post('/api/appointments').set('Authorization', `Bearer ${receptionToken}`)
      .send({ slot_id: slot, name: 'Desk patient', phone, age: 35, gender: 'other', payment_method: 'cash' });
    const publicSlot = async () => (await request(app).get(`/api/catalog/doctors/${doctorId}`).expect(200))
      .body.upcoming_slots.find((item: { id: number }) => item.id === Number(session.id));

    const first = (await bookPatient(patientToken).expect(201)).body.appointment;
    expect(first).toMatchObject({ serial_number: 1, consultation_time_12h: '9:00 AM' });
    const deskOptions = await request(app).get(`/api/catalog/slots-api?doctor=${doctorId}&date=${day}`)
      .set('Authorization', `Bearer ${receptionToken}`).expect(200);
    expect(deskOptions.body.slots.find((item: { id: number }) => item.id === Number(session.id)))
      .toMatchObject({ visible_capacity: 3, visible_booked: 1, visible_remaining: 2, next_consultation_time_12h: '9:05 AM' });
    const [second, third] = await Promise.all([bookAtDesk('01740000001').expect(201), bookPatient(otherPatientToken).expect(201)]);
    const visits = [second.body.appointment, third.body.appointment].sort((a, b) => a.serial_number - b.serial_number);
    expect(visits.map((visit) => [visit.serial_number, visit.consultation_time_12h]))
      .toEqual([[2, '9:05 AM'], [3, '9:10 AM']]);
    expect(await publicSlot()).toMatchObject({ visible_capacity: 3, visible_booked: 3, visible_remaining: 0, booking_window_open: true, is_full: true });
    await bookAtDesk('01740000002').expect(400);

    await request(app).post(`/api/appointments/${first.id}/cancel`).set('Authorization', `Bearer ${adminToken}`)
      .send({ actor_type: 'doctor', reason: 'Release the first interval' }).expect(200);
    const replacement = (await bookAtDesk('01740000002').expect(201)).body.appointment;
    expect(replacement).toMatchObject({ serial_number: 1, consultation_time_12h: '9:00 AM' });
    await request(app).put(`${endpoint}/${ruleId}`).set('Authorization', `Bearer ${doctorToken}`)
      .send({ ...limited, end_time: '09:20', capacity: 4 }).expect(200);
    expect(await publicSlot()).toMatchObject({ visible_remaining: 1, next_consultation_time_12h: '9:15 AM' });
    expect((await bookAtDesk('01740000003').expect(201)).body.appointment)
      .toMatchObject({ serial_number: 4, consultation_time_12h: '9:15 AM' });
    const admin = await request(app).get(`/api/staff/${doctorUser.id}`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    const rules = admin.body.member.doctor_profile.weekly as Array<{ id: number }>;
    await request(app).put(`/api/staff/${doctorUser.id}`).set('Authorization', `Bearer ${adminToken}`)
      .send({ schedule_rules: rules.map((rule) => rule.id === ruleId ? { ...rule, booking_mode: 'unlimited' } : rule) }).expect(200);
    const unlimited = await publicSlot();
    expect(unlimited).toMatchObject({ booking_open: true, is_full: false });
    expect(unlimited.visible_capacity).toBeUndefined();
    expect(unlimited.visible_booked).toBeUndefined();
    expect(unlimited.visible_remaining).toBeUndefined();
    expect((await bookAtDesk('01740000004').expect(201)).body.appointment)
      .toMatchObject({ serial_number: 5, consultation_time_12h: null });
    const preserved = await request(app).get(`/api/appointments/${visits[1].id}`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(preserved.body.appointment.consultation_time_12h).toBe('9:10 AM');
    const later = await prisma.appointmentSlot.findFirstOrThrow({
      where: { templateId: BigInt(ruleId), date: { gt: session.date }, unlimited: true },
    });
    const rescheduled = await request(app).put(`/api/appointments/${replacement.id}/reschedule`).set('Authorization', `Bearer ${adminToken}`)
      .send({ slot_id: String(later.id) }).expect(200);
    expect(rescheduled.body.appointment).toMatchObject({ consultation_time_12h: null, serial_number: 1 });
  });

  it('stores refund review notes and documents with assigned staff access', async () => {
    const appt = await createAppointment({ actor: patientUser, slotId: slotOneId, patientId: patientUser.id });
    await recordCashPayment(appt.id, receptionUser);
    await cancelAppointment(appt.id, adminUser, { reason: 'Patient requested cancellation' });
    const refund = await prisma.refundRequest.findUniqueOrThrow({ where: { appointmentId: appt.id } });
    const endpoint = `/api/refunds/${refund.id}/evidence`;
    const admin = `Bearer ${adminToken}`;
    const desk = `Bearer ${receptionToken}`;
    await request(app).post(endpoint).set('Authorization', desk).field('note', 'Unapproved').expect(404);
    await request(app).post(endpoint).set('Authorization', admin).field('note', 'Counter receipt reviewed')
      .attach('document', Buffer.from('%PDF-1.4 refund fixture'), 'receipt.pdf').expect(200);
    await request(app).get(endpoint).set('Authorization', `Bearer ${patientToken}`).expect(403);
    await approveRefund(refund.id, adminUser);
    const visible = await request(app).get('/api/refunds?status=approved').set('Authorization', desk).expect(200);
    expect(visible.body.refunds[0].review_note).toBe('Counter receipt reviewed');
    await request(app).get(endpoint).set('Authorization', desk).expect(200);
  });

});
