import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { CommunicationPreviewPage } from "./CommunicationPreviewPage.tsx";

describe("CommunicationPreviewPage", () => {
  it("updates preferences using the local preview API", async () => {
    const user = userEvent.setup();
    render(<CommunicationPreviewPage />);

    expect(
      await screen.findByText("New sign-in to your account"),
    ).toBeInTheDocument();
    const saveButton = screen.getByRole("button", { name: "Save" });
    expect(saveButton).toBeDisabled();
    expect(screen.queryByText("Configure below to enable")).toBeNull();
    await user.selectOptions(
      screen.getByLabelText("Preferred channel"),
      "discord",
    );
    expect(saveButton).toBeEnabled();
    await user.click(saveButton);

    expect(
      await screen.findByText("Communication preferences saved"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByLabelText("Preferred channel")).toHaveValue("discord"),
    );
    await waitFor(() => expect(saveButton).toBeDisabled());
  });

  it("opens channel verification in a dialog", async () => {
    const user = userEvent.setup();
    render(<CommunicationPreviewPage />);

    const telegram = await screen.findByLabelText("Telegram Username");
    await user.type(telegram, "alice_preview");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(
      await screen.findByRole("dialog", { name: "Verify Telegram" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Open Telegram to verify" }),
    ).toBeInTheDocument();
  });

  it("saves legacy login alerts immediately when toggled", async () => {
    const user = userEvent.setup();
    render(<CommunicationPreviewPage />);

    const toggle = await screen.findByRole("switch", {
      name: "Legacy login alerts",
    });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    await user.click(toggle);

    expect(
      await screen.findByText("Communication preferences saved"),
    ).toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-checked", "false");
    const saveButton = screen.getByRole("button", { name: "Save" });
    expect(saveButton).toBeDisabled();

    await user.selectOptions(
      screen.getByLabelText("Preferred channel"),
      "discord",
    );
    await user.click(saveButton);
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(screen.getByLabelText("Preferred channel")).toHaveValue("discord");
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });

  it("lets email-only accounts change legacy login alerts", async () => {
    const user = userEvent.setup();
    render(<CommunicationPreviewPage availableCommsChannels={["email"]} />);

    const toggle = await screen.findByRole("switch", {
      name: "Legacy login alerts",
    });
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    await user.click(toggle);

    expect(
      await screen.findByText("Communication preferences saved"),
    ).toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });
});
