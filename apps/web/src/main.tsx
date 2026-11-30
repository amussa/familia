import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { UpdateBanner } from "./components/UpdateBanner";
import "./index.css";
import "./lib/theme";
import "./lib/viewport";
import { ApiError } from "./lib/api";
// cedo: guarda a oferta de instalação do Chrome, que chega uma só vez
import { registerServiceWorker } from "./lib/pwa";
import { watchForUpdates } from "./lib/update";

registerServiceWorker();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: (n, err) => !(err instanceof ApiError && err.status < 500) && n < 2,
    },
  },
});

// versão nova depois de um deploy: recarrega sozinha quando não se perde nada (nada a gravar, nada escrito)
watchForUpdates(() => queryClient.isMutating() > 0);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
      <UpdateBanner />
    </QueryClientProvider>
  </StrictMode>,
);
