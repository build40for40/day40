export interface Env {
  DB: D1Database;
  /** The shared WorkOS account, which emails admins their sign-in code. */
  WORKOS_API_KEY?: string;
  WORKOS_CLIENT_ID: string;
  /** Anyone with a verified address here may sign in to the admin. */
  ADMIN_DOMAIN: string;
  /** The Ghost site whose members can save their progress. */
  GHOST_URL: string;
  /** Local development only: skips the admin sign in. Never set it on the deployed Worker. */
  DEV_ADMIN?: string;
}
