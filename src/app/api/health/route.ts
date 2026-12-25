import { NextResponse } from "next/server";
import { docClient } from "@/infrastructure/database/dynamodb/client";
import { ListTablesCommand } from "@aws-sdk/client-dynamodb";
import { logger } from "@/infrastructure/logging/logger";
import { getStorageAdapter } from "@/infrastructure/storage";
import { serializeError } from "@/lib/serializeError";

/** Public endpoint: error details go to the log, never to the response. */
async function check(
  name: string,
  run: () => Promise<unknown>,
): Promise<{ status: "ok" | "error" }> {
  try {
    await run();
    return { status: "ok" };
  } catch (error) {
    logger.error(`Health check failed: ${name}`, {
      component: "health",
      error: serializeError(error),
    });
    return { status: "error" };
  }
}

export async function GET() {
  const checks = {
    database: await check("database", () =>
      docClient.send(new ListTablesCommand({})),
    ),
    storage: await check("storage", () =>
      getStorageAdapter().listFiles("health-check/"),
    ),
  };

  const allOk = Object.values(checks).every((c) => c.status === "ok");

  return NextResponse.json(
    { status: allOk ? "healthy" : "unhealthy", checks },
    { status: allOk ? 200 : 503 },
  );
}
