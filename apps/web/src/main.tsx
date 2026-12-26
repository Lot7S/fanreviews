import { Account } from "./Account";
import { Catalogue } from "./Catalogue";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App";
import { PublicProfile, PublicReview } from "./Reviews";
import { Moderation } from "./Moderation";
const reviewId = location.pathname.match(/^\/reviews\/(\d+)\/?$/)?.[1];
const memberId = location.pathname.match(/^\/members\/(\d+)\/?$/)?.[1];
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    {reviewId ? (
      <PublicReview id={reviewId} />
    ) : memberId ? (
      <PublicProfile id={memberId} />
    ) : location.pathname === "/system" ? (
      <App />
    ) : location.pathname === "/admin" ? (
      <Moderation />
    ) : location.pathname === "/account" ||
      /^#(register|reset)=/.test(location.hash) ? (
      <Account />
    ) : (
      <Catalogue />
    )}
  </BrowserRouter>,
);
