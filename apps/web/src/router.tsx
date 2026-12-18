import { lazy } from "react";
import { createHashRouter, isRouteErrorResponse, Link, useRouteError } from "react-router";
import { AgreementPage } from "./agreement/AgreementPage.tsx";
import { AgreementsPage } from "./agreement/AgreementsPage.tsx";
import { HomePage } from "./home/HomePage.tsx";
import { Layout } from "./ui/Layout.tsx";
import { ErrorNote, Page } from "./ui/primitives.tsx";

const DocumentPage = lazy(() => import("./document/DocumentPage.tsx").then((m) => ({ default: m.DocumentPage })));
const EvalsPage = lazy(() => import("./evals/EvalsPage.tsx").then((m) => ({ default: m.EvalsPage })));
const MethodPage = lazy(() => import("./content/MethodPage.tsx").then((m) => ({ default: m.MethodPage })));
const ConnectorPage = lazy(() => import("./content/ConnectorPage.tsx").then((m) => ({ default: m.ConnectorPage })));

function NotFound() {
  return (
    <Page className="py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="mt-2 text-stone-600">
        This link does not match a page. <Link to="/" className="text-teal-700 underline-offset-2 hover:underline">Go to the start page</Link>.
      </p>
    </Page>
  );
}

function RouteError() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? error.message : "Something went wrong.";
  return (
    <Page className="py-16">
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">This page could not be shown</h1>
      <ErrorNote message={message} />
      <p className="mt-4 text-sm">
        <a href="#/" className="text-teal-700 underline-offset-2 hover:underline">
          Go to the start page
        </a>
      </p>
    </Page>
  );
}

export const router = createHashRouter([
  {
    path: "/",
    element: <Layout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <HomePage /> },
      { path: "agreements", element: <AgreementsPage /> },
      { path: "agreement/:id", element: <AgreementPage /> },
      { path: "doc/:docId", element: <DocumentPage /> },
      { path: "evals", element: <EvalsPage /> },
      { path: "method", element: <MethodPage /> },
      { path: "connector", element: <ConnectorPage /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);
