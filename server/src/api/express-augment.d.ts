// Adds the per-request tenant id set by the tenant-context middleware.
declare global {
  namespace Express {
    interface Request {
      tenantId: string;
    }
  }
}

export {};
