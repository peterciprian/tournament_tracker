import { callRpc, readBody, reply } from "../../../lib/matches/server";
import { tournamentInput } from "../../../lib/matches/validation";

export async function POST(request: Request) {
  const input = tournamentInput(await readBody(request));
  return input ? callRpc("create_tournament", input) : reply("invalid", 400);
}
