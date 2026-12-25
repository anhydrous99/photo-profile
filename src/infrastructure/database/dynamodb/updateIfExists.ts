import { UpdateCommand, type UpdateCommandInput } from "@aws-sdk/lib-dynamodb";
import { docClient } from "./client";

/**
 * Update a record, doing nothing when its ConditionExpression fails.
 *
 * A plain UpdateCommand creates missing records, so stale ids from an open
 * admin tab would bring deleted albums back.
 */
export async function updateIfExists(
  input: UpdateCommandInput & { ConditionExpression: string },
): Promise<void> {
  try {
    await docClient.send(new UpdateCommand(input));
  } catch (error) {
    if (
      error instanceof Error &&
      error.name === "ConditionalCheckFailedException"
    ) {
      return;
    }
    throw error;
  }
}
