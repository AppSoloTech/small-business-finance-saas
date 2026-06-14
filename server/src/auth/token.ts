import jwt from 'jsonwebtoken';
import { env } from '../config/env.ts';

export interface SessionClaims {
  userId: string;
  tenantId: string;
}

export function signToken(claims: SessionClaims): string {
  return jwt.sign(claims, env.appSecret, { expiresIn: '7d' });
}

// Returns the claims, or null if the token is missing/invalid/expired.
export function verifyToken(token: string): SessionClaims | null {
  try {
    const decoded = jwt.verify(token, env.appSecret) as jwt.JwtPayload;
    if (typeof decoded.userId === 'string' && typeof decoded.tenantId === 'string') {
      return { userId: decoded.userId, tenantId: decoded.tenantId };
    }
    return null;
  } catch {
    return null;
  }
}
