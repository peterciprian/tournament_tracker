import { callRpc, readBody, reply } from "../../../../../lib/matches/server";
import { resultInput } from "../../../../../lib/matches/results";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const input = resultInput(id, await readBody(request), false);
  return input ? callRpc("complete_scheduled_match", input) : reply("invalid", 400);
}
