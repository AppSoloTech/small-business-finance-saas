-- Login is by email, so email must be globally unique (not just per-tenant).
ALTER TABLE users ADD CONSTRAINT users_email_unique UNIQUE (email);
