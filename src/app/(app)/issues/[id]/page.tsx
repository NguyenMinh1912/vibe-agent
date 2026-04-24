export default async function IssueDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <div className="p-6">
      <h1 className="text-lg font-semibold tracking-tight">Issue {id}</h1>
    </div>
  );
}
