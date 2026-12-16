import { callRpc, readBody, reply } from "../../../../../lib/matches/server";
import { resultInput } from "../../../../../lib/matches/results";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const input = resultInput(id, await readBody(request, 16384), true);
  return input ? callRpc("correct_scheduled_match_result", input) : reply("invalid", 400);
}
