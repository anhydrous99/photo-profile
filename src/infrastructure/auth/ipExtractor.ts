import { env } from "@/infrastructure/config/env";
import { headers } from "next/headers";

/**
 * Client IP for rate limiting, or "unknown" when it cannot be trusted.
 *
 * Vercel overwrites x-real-ip, so clients cannot fake it there. Any other host
 * must set TRUST_PROXY=true and have its proxy overwrite x-real-ip.
 */
export async function getClientIP(): Promise<string> {
  if (!process.env.VERCEL && !env.TRUST_PROXY) return "unknown";
  return (await headers()).get("x-real-ip") || "unknown";
}
