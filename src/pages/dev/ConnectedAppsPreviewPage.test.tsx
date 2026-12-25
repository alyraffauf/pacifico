import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ConnectedAppsPreviewPage } from "./ConnectedAppsPreviewPage.tsx";

describe("ConnectedAppsPreviewPage", () => {
  it("revokes remembered choices using the local preview API", async () => {
    const user = userEvent.setup();
    render(<ConnectedAppsPreviewPage />);

    expect(
      await screen.findByRole("heading", { name: "Feed Reader" }),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", {
        name: "Revoke remembered choices for Feed Reader",
      }),
    );
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Revoke",
      }),
    );

    expect(await screen.findByText("Choices revoked")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Feed Reader" }),
    ).not.toBeInTheDocument();
  });
});
