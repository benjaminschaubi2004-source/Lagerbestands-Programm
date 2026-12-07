import { getMaterialien } from "@/actions/materialien";
import { getGroessen } from "@/actions/groessen";
import { getAutos } from "@/actions/autos";
import { getWebLinks } from "@/actions/links";
import { DemoClientPage } from "@/components/DemoClientPage";
import { protectRoute } from "@/lib/auth";
import {
  DEMO_FALLBACK_MATERIALIEN,
  DEMO_FALLBACK_GROESSEN,
  DEMO_FALLBACK_AUTOS,
  DEMO_FALLBACK_LINKS,
} from "@/lib/demoFallbackData";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Lagerliste Demo – Vollfunktionsfähige Testumgebung",
  description: "Demo-Version der Lagerliste für Vorführungs- und Schulungszwecke ohne Auswirkung auf echte Bestände",
};

export default async function DemoPage() {
  await protectRoute(["TECHNIKER", "MONTEUR", "OFFICE", "ADMIN"], "/demo");

  let materialien = DEMO_FALLBACK_MATERIALIEN;
  let groessen = DEMO_FALLBACK_GROESSEN;
  let autos = DEMO_FALLBACK_AUTOS;
  let links = DEMO_FALLBACK_LINKS;

  try {
    const [m, g, a, l] = await Promise.all([
      getMaterialien(),
      getGroessen(),
      getAutos(),
      getWebLinks(),
    ]);
    if (m && m.length > 0) materialien = m;
    if (g && g.length > 0) groessen = g;
    if (a && a.length > 0) autos = a;
    if (l && l.length > 0) links = l;
  } catch (err) {
    console.warn("Konnte Daten für Demo nicht direkt aus DB laden, nutze statisches Fallback:", err);
  }

  return (
    <DemoClientPage
      initialMaterialien={materialien}
      initialGroessen={groessen}
      initialAutos={autos}
      initialLinks={links}
    />
  );
}
