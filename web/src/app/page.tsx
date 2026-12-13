import { SonoCarApp } from "@/components/SonoCarApp";

export const dynamic = "force-dynamic";

export default function Page() {
  const aiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  return <SonoCarApp initialAiConfigured={aiConfigured} />;
}
