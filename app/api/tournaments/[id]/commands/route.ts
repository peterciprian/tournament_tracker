import { callRpc, readBody, reply } from "../../../../../lib/matches/server";
import { workspaceCommandInput } from "../../../../../lib/tournaments/validation";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const input = workspaceCommandInput(id, await readBody(request));
  return input ? callRpc("apply_tournament_workspace_command", input) : reply("invalid", 400);
}
