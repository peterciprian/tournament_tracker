import { callRpc, readBody, reply } from "../../../lib/matches/server";
import { matchInput } from "../../../lib/matches/validation";

export async function POST(request: Request) {
  const input = matchInput(await readBody(request));
  return input ? callRpc("create_match", input) : reply("invalid", 400);
}
