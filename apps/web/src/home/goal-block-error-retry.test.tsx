import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RETRY_TEXT } from "@/lib/retry-text";
import { GoalBlock } from "./home-goal";
import { HomeRoleProvider } from "./home-parts";

const noRetry = () => undefined;

const failedGoal = (retryable: boolean) =>
  renderToStaticMarkup(
    <HomeRoleProvider value="owner">
      <GoalBlock
        block={{ retryable, status: "error" }}
        onRetry={noRetry}
        projection={null}
        today={null}
        view={null}
      />
    </HomeRoleProvider>
  );

describe("Meta que não carregou: o botão de tentar de novo", () => {
  it("aparece quando o erro pode passar se o lojista tentar de novo", () => {
    const html = failedGoal(true);
    expect(html).toContain("Não foi possível carregar a meta");
    expect(html).toContain(RETRY_TEXT);
  });

  it("não aparece quando o erro não passa sozinho (acesso negado ou pedido inválido)", () => {
    const html = failedGoal(false);
    expect(html).toContain("Não foi possível carregar a meta.");
    expect(html).not.toContain(RETRY_TEXT);
    expect(html).not.toContain("<button");
  });
});
