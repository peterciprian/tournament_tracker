import { callRpc, readBody, reply } from "../../../../../lib/matches/server";
import { commandInput } from "../../../../../lib/matches/validation";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const input = commandInput(id, await readBody(request));
  return input ? callRpc("apply_match_command", input) : reply("invalid", 400);
}
