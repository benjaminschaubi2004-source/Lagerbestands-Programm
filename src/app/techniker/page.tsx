import { getMaterialien, getBuchungen } from "@/actions/materialien";
import { getGroessen } from "@/actions/groessen";
import { getAutos } from "@/actions/autos";
import { getMonteurNotizen } from "@/actions/notizen";
import { protectRoute } from "@/lib/auth";
import { TechnikerClientPage } from "@/components/TechnikerClientPage";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Monteur-Assistent – Lagerliste",
  description: "Mobile Materialauswahl, Notizblock, Einnahme und Ausgabe für Monteure",
};

export default async function TechnikerPage(props: {
  searchParams?: Promise<{ app?: string; lock?: string }>;
}) {
  const searchParams = props.searchParams ? await props.searchParams : {};
  const isLocked = searchParams.app === "1" || searchParams.app === "techniker" || searchParams.lock === "1";
  const { currentUser } = await protectRoute(["TECHNIKER", "MONTEUR", "ADMIN"], "/techniker");

  const [materialien, groessen, buchungen, autos, notizen] = await Promise.all([
    getMaterialien(),
    getGroessen(),
    getBuchungen(30),
    getAutos(),
    getMonteurNotizen(),
  ]);

  return (
    <TechnikerClientPage
      initialMaterialien={materialien}
      initialGroessen={groessen}
      initialBuchungen={buchungen}
      initialAutos={autos}
      initialNotizen={notizen}
      currentUser={currentUser}
      isLocked={isLocked}
    />
  );
}
