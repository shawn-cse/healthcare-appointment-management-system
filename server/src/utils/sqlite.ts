import { Prisma, type PrismaClient } from '@prisma/client';
import { prisma } from '../config/db.js';

type DbClient = PrismaClient | Prisma.TransactionClient;

export async function userExistsByEmailCI(
  email: string,
  excludeUserId?: bigint | number,
  db: DbClient = prisma
): Promise<boolean> {
  if (!email) return false;
  const rows = excludeUserId !== undefined
    ? await db.$queryRaw<Array<{ id: bigint }>>`
        SELECT id FROM hospital_user
        WHERE LOWER(email) = LOWER(${email}) AND id <> ${BigInt(excludeUserId)}
        LIMIT 1
      `
    : await db.$queryRaw<Array<{ id: bigint }>>`
        SELECT id FROM hospital_user
        WHERE LOWER(email) = LOWER(${email})
        LIMIT 1
      `;
  return rows.length > 0;
}

export async function userExistsByUsernameOrEmailOrPhoneCI(
  value: string,
  excludeUserId?: bigint | number,
  db: DbClient = prisma
): Promise<boolean> {
  if (!value) return false;
  const rows = excludeUserId !== undefined
    ? await db.$queryRaw<Array<{ id: bigint }>>`
        SELECT id FROM hospital_user
        WHERE (LOWER(username) = LOWER(${value}) OR LOWER(email) = LOWER(${value}) OR phone = ${value})
          AND id <> ${BigInt(excludeUserId)}
        LIMIT 1
      `
    : await db.$queryRaw<Array<{ id: bigint }>>`
        SELECT id FROM hospital_user
        WHERE LOWER(username) = LOWER(${value}) OR LOWER(email) = LOWER(${value}) OR phone = ${value}
        LIMIT 1
      `;
  return rows.length > 0;
}

export async function findUserIdsByLoginIdentifierCI(
  identifier: string,
  normalizedPhone: string,
  db: DbClient = prisma
): Promise<bigint[]> {
  const rows = await db.$queryRaw<Array<{ id: bigint }>>`
    SELECT id FROM hospital_user
    WHERE LOWER(username) = LOWER(${identifier})
       OR LOWER(email) = LOWER(${identifier})
       OR phone = ${normalizedPhone}
    LIMIT 5
  `;
  return rows.map((r) => r.id);
}

export async function findChamberIdByRoomNumberCI(
  roomNumber: string,
  db: DbClient = prisma
): Promise<bigint | null> {
  const rows = await db.$queryRaw<Array<{ id: bigint }>>`
    SELECT id FROM hospital_chamber WHERE LOWER(room_number) = LOWER(${roomNumber}) LIMIT 1
  `;
  return rows[0]?.id ?? null;
}

export async function findDepartmentIdByNameCI(
  name: string,
  excludeId?: bigint | number,
  db: DbClient = prisma
): Promise<bigint | null> {
  const rows = excludeId !== undefined
    ? await db.$queryRaw<Array<{ id: bigint }>>`
        SELECT id FROM hospital_department
        WHERE LOWER(name) = LOWER(${name}) AND id <> ${BigInt(excludeId)}
        LIMIT 1
      `
    : await db.$queryRaw<Array<{ id: bigint }>>`
        SELECT id FROM hospital_department
        WHERE LOWER(name) = LOWER(${name})
        LIMIT 1
      `;
  return rows[0]?.id ?? null;
}

export async function appointmentExistsByReferenceCI(
  reference: string,
  db: DbClient = prisma
): Promise<boolean> {
  const rows = await db.$queryRaw<Array<{ id: bigint }>>`
    SELECT id FROM hospital_appointment WHERE LOWER(reference) = LOWER(${reference}) LIMIT 1
  `;
  return rows.length > 0;
}

export async function complaintExistsByTicketCodeCI(
  ticketCode: string,
  db: DbClient = prisma
): Promise<boolean> {
  const rows = await db.$queryRaw<Array<{ id: bigint }>>`
    SELECT id FROM hospital_complaint WHERE LOWER(ticket_code) = LOWER(${ticketCode}) LIMIT 1
  `;
  return rows.length > 0;
}

export async function findDoctorUserIdsByUsernameVariantsCI(
  variants: string[],
  db: DbClient = prisma
): Promise<bigint[]> {
  const lowered = variants.map((v) => v.toLowerCase()).filter(Boolean);
  if (lowered.length === 0) return [];
  const rows = await db.$queryRaw<Array<{ id: bigint }>>`
    SELECT id FROM hospital_user
    WHERE LOWER(username) IN (${Prisma.join(lowered)})
  `;
  return rows.map((r) => r.id);
}

export async function findDoctorUserIdsByFullNameCI(
  first: string,
  last: string,
  db: DbClient = prisma
): Promise<bigint[]> {
  const rows = await db.$queryRaw<Array<{ id: bigint }>>`
    SELECT id FROM hospital_user
    WHERE is_active = 1
      AND LOWER(first_name) = LOWER(${first})
      AND LOWER(last_name) = LOWER(${last})
  `;
  return rows.map((r) => r.id);
}

export async function findDoctorUserIdsByFirstNameExactAndLastContainsCI(
  first: string,
  lastPart: string,
  db: DbClient = prisma
): Promise<bigint[]> {
  const rows = await db.$queryRaw<Array<{ id: bigint }>>`
    SELECT id FROM hospital_user
    WHERE is_active = 1
      AND LOWER(first_name) = LOWER(${first})
      AND LOWER(last_name) LIKE ${`%${lastPart.toLowerCase()}%`}
  `;
  return rows.map((r) => r.id);
}

export async function findDoctorUserIdsBySingleNameCI(
  name: string,
  field: 'first_name' | 'last_name',
  db: DbClient = prisma
): Promise<bigint[]> {
  const rows = field === 'first_name'
    ? await db.$queryRaw<Array<{ id: bigint }>>`
        SELECT id FROM hospital_user WHERE is_active = 1 AND LOWER(first_name) = LOWER(${name})
      `
    : await db.$queryRaw<Array<{ id: bigint }>>`
        SELECT id FROM hospital_user WHERE is_active = 1 AND LOWER(last_name) = LOWER(${name})
      `;
  return rows.map((r) => r.id);
}

