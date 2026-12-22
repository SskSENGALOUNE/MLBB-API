import { Routes, Route } from "react-router-dom";
import { MeProvider } from "@/lib/useMe";
import { Layout } from "@/layout/Layout";
import Live from "@/pages/Live";
import Teams from "@/pages/Teams";
import TeamDetail from "@/pages/TeamDetail";
import Tournaments from "@/pages/Tournaments";
import Stats from "@/pages/Stats";
import Settings from "@/pages/Settings";
import Overlay from "@/pages/Overlay";
import Themes from "@/pages/Themes";

export default function App() {
  return (
    <MeProvider>
      <Layout>
        <Routes>
          <Route path="/" element={<Live />} />
          <Route path="/teams" element={<Teams />} />
          <Route path="/teams/:id" element={<TeamDetail />} />
          <Route path="/tournaments" element={<Tournaments />} />
          <Route path="/stats" element={<Stats />} />
          <Route path="/overlay" element={<Overlay />} />
          <Route path="/themes" element={<Themes />} />
          <Route path="/settings" element={<Settings />} />
        </Routes>
      </Layout>
    </MeProvider>
  );
}
