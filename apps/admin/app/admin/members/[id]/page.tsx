import { AdminMemberEditorPage } from "@/components/admin-member-editor-page";

type RouteParams = Promise<{
  id: string;
}>;

export default async function AdminMemberRoute({ params }: { params: RouteParams }) {
  const { id } = await params;

  return <AdminMemberEditorPage mode="edit" memberId={id} />;
}
