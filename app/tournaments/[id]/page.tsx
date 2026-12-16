import TournamentWorkspace from "../../../components/tournaments/workspace";

export default async function TournamentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TournamentWorkspace key={id} tournamentId={id} />;
}
