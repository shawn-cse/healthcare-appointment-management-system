import { randomInt } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { HttpError } from '../middleware/error.js';
import { userExistsByUsernameOrEmailOrPhoneCI } from './sqlite.js';

export const USERNAME_REGEX = /^[a-zA-Z0-9]+(\.[a-zA-Z0-9]+)*$/;
export const USERNAME_FORMAT_ERROR =
  'Username may only contain letters, numbers, and dots (.) — underscores (_) are not allowed.';

export function validateUsernameFormat(username: string): string | null {
  if (!username) return 'Username is required.';
  if (!USERNAME_REGEX.test(username)) return USERNAME_FORMAT_ERROR;
  return null;
}

export function validateNewPatientUsername(username: string): string | null {
  if (username.length < 5 || username.length > 150) {
    return 'Username must be 5 to 150 characters long.';
  }
  if (!/^[A-Za-z0-9]+$/.test(username)) return 'Username may only contain letters and numbers.';
  return null;
}

export async function resolveNewPatientUsername(
  requested: string,
  tx: Prisma.TransactionClient
): Promise<string> {
  if (requested) {
    const error = validateNewPatientUsername(requested);
    if (error) throw new HttpError(400, error);
    if (await userExistsByUsernameOrEmailOrPhoneCI(requested, undefined, tx)) {
      throw new HttpError(400, 'This username conflicts with another account identifier.');
    }
    return requested;
  }

  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = `patient${randomInt(10_000_000, 100_000_000)}`;
    if (!(await userExistsByUsernameOrEmailOrPhoneCI(candidate, undefined, tx))) return candidate;
  }
  throw new HttpError(503, 'Could not generate a username. Please try again.');
}
