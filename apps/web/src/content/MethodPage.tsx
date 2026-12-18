import { contentRequest, useResource } from "../data/load.ts";
import { useTitle } from "../ui/hooks.ts";
import { Markdown } from "../ui/Markdown.tsx";
import { Loaded, Page } from "../ui/primitives.tsx";

export function MethodPage() {
  useTitle("Method");
  const content = useResource(contentRequest("method"));
  return (
    <Page className="pt-10">
      <article className="max-w-3xl">
        <Loaded resource={content} label="Loading the method">
          {(markdown) => <Markdown source={markdown} />}
        </Loaded>
      </article>
    </Page>
  );
}
