export interface Env {
  DB: D1Database;
  ANTHROPIC_API_KEY?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  /** Local development only: skips the Access check. Never set it on the deployed Worker. */
  DEV_ADMIN?: string;
}
