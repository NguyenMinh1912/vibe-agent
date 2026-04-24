export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <div className="p-6">
      <h1 className="text-lg font-semibold tracking-tight">Project {id}</h1>
    </div>
  );
}
