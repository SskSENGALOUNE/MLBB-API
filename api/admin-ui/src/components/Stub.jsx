import { Construction } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";

export function Stub({ title }) {
  return (
    <div>
      <PageHeader title={title} />
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-16 text-center text-muted-foreground">
          <Construction className="size-10 text-primary" />
          <p>หน้านี้กำลังย้ายมา React — เร็วๆ นี้</p>
        </CardContent>
      </Card>
    </div>
  );
}
