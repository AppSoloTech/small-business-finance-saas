// Per-request identity set by the auth middleware (derived from the token).
declare global {
  namespace Express {
    interface Request {
      tenantId: string;
      userId: string;
    }
  }
}

export {};
