"use client";

import { useState } from "react";
import { Card } from "@c3/ui";
import { removeMemberPhoto, uploadMemberPhoto } from "@/lib/admin-media";
import { useAdminData } from "./admin-provider";
import { AvatarUploader } from "./avatar-uploader";

const noLocalPreview = () => undefined;

/**
 * Foto de un miembro desde su ficha (solo administración). Subir y quitar llaman a /api/members/[id]/avatar. La foto
 * externa («Foto externa (https)») se muestra solo mientras no haya foto propia y nunca se toca desde aquí.
 */
export function MemberPhotoSection({
  memberId,
  name,
  externalUrl,
}: {
  memberId: string;
  name: string;
  /** avatarUrl externo de la tarjeta: se muestra si no hay foto propia. */
  externalUrl: string | null;
}) {
  const { getToken } = useAdminData();
  const [photoUrl, setPhotoUrl] = useState<string | null>(externalUrl);

  async function save(image: Blob) {
    const token = await getToken();
    const { avatarUrl } = await uploadMemberPhoto(token, memberId, image);
    setPhotoUrl(avatarUrl);
  }

  async function remove() {
    const token = await getToken();
    await removeMemberPhoto(token, memberId);
    setPhotoUrl(externalUrl);
  }

  return (
    <Card className="grid gap-4 p-5 sm:p-6">
      <h2 className="text-sm font-semibold text-ink">Foto</h2>
      <AvatarUploader photoUrl={photoUrl} name={name} onLocalPreview={noLocalPreview} onSave={save} onRemove={remove} />
    </Card>
  );
}
