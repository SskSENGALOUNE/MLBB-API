import { createContext, useContext, useEffect, useState } from "react";
import { api } from "./api";

const MeContext = createContext({ me: null, auth: false, ready: false });

export function MeProvider({ children }) {
  const [state, setState] = useState({ me: null, auth: false, ready: false });

  useEffect(() => {
    let alive = true;
    api("/api/status")
      .then((s) => alive && setState({ me: s.me, auth: s.auth, ready: true }))
      .catch(() => alive && setState({ me: null, auth: false, ready: true }));
    return () => {
      alive = false;
    };
  }, []);

  return <MeContext.Provider value={state}>{children}</MeContext.Provider>;
}

export function useMe() {
  return useContext(MeContext);
}

// media accounts can view but not edit; live accounts can do everything
export function useCanEdit() {
  const { me } = useMe();
  return me?.role === "live";
}
