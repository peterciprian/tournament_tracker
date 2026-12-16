import TimerScreen from "../../../components/timer/timer-screen";

export default async function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TimerScreen key={id} matchId={id} />;
}
