import { Account } from "./Account";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App";
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    {location.pathname === "/system" ? <App /> : <Account />}
  </BrowserRouter>,
);
