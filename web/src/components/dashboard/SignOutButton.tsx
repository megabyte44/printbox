"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/primitives";
import { api } from "@/lib/client/api";

export function SignOutButton() {
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      className="!min-h-11 px-3 text-[15px]"
      onClick={async () => {
        await api("/api/auth/logout", { method: "POST" }).catch(() => {});
        router.push("/");
        router.refresh();
      }}
    >
      Sign out
    </Button>
  );
}
