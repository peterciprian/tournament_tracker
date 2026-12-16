import { callRpc, readBody, reply } from "../../../../../../../../lib/matches/server";
import { qualifierInput } from "../../../../../../../../lib/tournaments/advancement-validation";

type Context = { params: Promise<{ id: string; categoryId: string }> };

export async function POST(request: Request, { params }: Context) {
  const { id, categoryId } = await params;
  const input = qualifierInput(id, categoryId, await readBody(request, 262144));
  return input ? callRpc("save_category_qualifiers", input) : reply("invalid", 400);
}
