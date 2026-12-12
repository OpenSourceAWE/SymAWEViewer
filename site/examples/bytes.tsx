import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { SymAWEViewer } from "@symawe/viewer";

/** Fetches a run the way the host fetches everything else behind its login. */
async function fetchRun(url: string, token: string): Promise<ArrayBuffer> {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
  return response.arrayBuffer();
}

function App() {
  const [bytes, setBytes] = useState<ArrayBuffer | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetchRun("../runs/v3_psm_structure.arrow", "token-of-the-signed-in-user").then(
      setBytes,
      (failure: Error) => setError(failure.message),
    );
  }, []);

  return (
    <div style={{ height: "100dvh" }}>
      {error ?? (bytes && <SymAWEViewer data={bytes} />)}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
