import { useState } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { api, emptyProfile, type CvInfo, type CvRecipe, type FitReport, type MasterCv } from "@/api";
import { CvLibrary } from "@/components/profile/CvLibrary";
import { CvStudio } from "./CvStudio";
import { MasterCvPreview } from "./MasterCvPreview";
import { MasterEditor } from "./MasterEditor";

vi.mock("@/api", async (orig) => {
  const actual = await orig<typeof import("@/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      profile: vi.fn(),
      previewCv: vi.fn(),
      saveStudioCv: vi.fn(),
      cvFile: vi.fn(),
    },
  };
});

const cv = (over: Partial<CvInfo>): CvInfo => ({
  id: "a",
  label: "General",
  fileName: "General.pdf",
  mime: "application/pdf",
  size: 2048,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  isDefault: false,
  favourite: true,
  tags: [],
  kind: "uploaded",
  origin: null,
  ...over,
});

const emptyMaster: MasterCv = {
  version: 1,
  updatedAt: "",
  headline: "",
  summary: "",
  experience: [],
  projects: [],
  education: [],
  skills: [],
  certifications: [],
  awards: [],
};

describe("CvLibrary", () => {
  const props = { setCvs: vi.fn(), error: null, setError: vi.fn(), onEditInStudio: vi.fn(), onOpenStudio: vi.fn() };

  it("lists favourites before other CVs", () => {
    render(
      <CvLibrary
        {...props}
        masterRev="r1"
        cvs={[cv({ id: "a", label: "Backend", isDefault: true }), cv({ id: "b", label: "Archive", favourite: false })]}
      />,
    );
    const fav = screen.getByRole("region", { name: "Favourites" });
    const other = screen.getByRole("region", { name: "Other CVs" });
    expect(within(fav).getByText("Backend")).toBeInTheDocument();
    expect(within(other).getByText("Archive")).toBeInTheDocument();
    expect(within(fav).queryByText("Archive")).toBeNull();
  });

  it("flags a generated CV built from an older master and offers a rebuild", () => {
    render(
      <CvLibrary
        {...props}
        masterRev="new"
        cvs={[cv({ kind: "generated", origin: { type: "studio", masterRev: "old", recipe: {} } })]}
      />,
    );
    expect(screen.getByText("Out of date")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Rebuild/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Edit in studio/ })).toBeInTheDocument();
  });

  it("does not let the default CV leave favourites", () => {
    render(<CvLibrary {...props} masterRev={null} cvs={[cv({ isDefault: true })]} />);
    expect(screen.getByRole("button", { name: /always a favourite/ })).toBeDisabled();
  });
});

function Harness({ onChange }: { onChange: (m: MasterCv) => void }) {
  const [m, setM] = useState(emptyMaster);
  return (
    <MasterEditor
      master={m}
      onChange={(next) => {
        setM(next);
        onChange(next);
      }}
    />
  );
}

describe("MasterEditor", () => {
  it("exposes section navigation for jumping within the form", async () => {
    const user = userEvent.setup();
    render(<Harness onChange={vi.fn()} />);
    const navs = screen.getAllByRole("navigation", { name: "Master CV sections" });
    expect(navs.length).toBeGreaterThanOrEqual(1);
    const experience = within(navs[0]).getByRole("button", { name: "Experience" });
    expect(experience).toBeInTheDocument();
    await user.click(experience);
    expect(document.getElementById("master-experience")).toBeTruthy();
  });

  it("adds a role and a bullet", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: /Add role/ }));
    expect(onChange.mock.lastCall?.[0].experience).toHaveLength(1);
    await user.type(screen.getByLabelText("Role"), "Engineer");
    await user.type(screen.getByLabelText("Company"), "Acme");
    await user.type(screen.getByLabelText("Acme bullet 1"), "Shipped it");
    const last = onChange.mock.lastCall?.[0] as MasterCv;
    expect(last.experience[0]).toMatchObject({ role: "Engineer", company: "Acme" });
    expect(last.experience[0].bullets[0].text).toBe("Shipped it");
  });

  it("removes a role", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: /Add role/ }));
    await user.click(screen.getByRole("button", { name: /Remove role 1/ }));
    expect(onChange.mock.lastCall?.[0].experience).toHaveLength(0);
  });
});

describe("MasterCvPreview", () => {
  it("previews the full master with no page limit", async () => {
    const recipe: CvRecipe = {
      paper: "letter",
      font: "sans",
      accent: "ink",
      maxPages: 1,
      educationFirst: false,
      headline: "Override",
      summaryMode: "custom",
      summaryText: "Custom",
      hidden: ["b1"],
    };
    const report: FitReport = {
      engine: "test",
      paper: "letter",
      maxPages: 0,
      pages: 3,
      fits: true,
      level: 0,
      levels: 5,
      fontPt: 10.5,
      fill: 0,
      dropped: [],
      attempts: 1,
    };
    vi.mocked(api.previewCv).mockResolvedValue({ pdfBase64: btoa("pdf"), report, recipe: { ...recipe, maxPages: 0 }, sourceRev: "source-1" });

    render(
      <MasterCvPreview
        master={{
          ...emptyMaster,
          summary: "Wrote the first program.",
          experience: [{ id: "x1", company: "Acme", role: "Engineer", location: "", start: "", end: "", current: false, bullets: [{ id: "b1", text: "Shipped it" }] }],
        }}
        baseRecipe={recipe}
      />,
    );

    expect(await screen.findByTitle("Master CV preview")).toBeInTheDocument();
    expect(screen.getByTestId("master-preview-fit")).toHaveTextContent("3 pages");
    await waitFor(() => {
      const sent = vi.mocked(api.previewCv).mock.lastCall?.[0];
      expect(sent).toMatchObject({ maxPages: 0, hidden: [], summaryMode: "master", headline: null });
    });
  });

  it("shows an empty state when there is nothing to preview", () => {
    render(<MasterCvPreview master={emptyMaster} baseRecipe={{
      paper: "letter",
      font: "sans",
      accent: "ink",
      maxPages: 1,
      educationFirst: false,
      headline: null,
      summaryMode: "master",
      summaryText: "",
      hidden: [],
    }} />);
    expect(screen.getByText("Your master CV is empty")).toBeInTheDocument();
    expect(api.previewCv).not.toHaveBeenCalled();
  });
});

describe("CvStudio", () => {
  it("hides a personal detail from the same kind of checklist as bullets", async () => {
    const user = userEvent.setup();
    const recipe: CvRecipe = {
      paper: "letter",
      font: "sans",
      accent: "ink",
      maxPages: 1,
      educationFirst: false,
      headline: "Analyst",
      summaryMode: "master",
      summaryText: "",
      hidden: [],
    };
    const report: FitReport = {
      engine: "test",
      paper: "letter",
      maxPages: 1,
      pages: 1,
      fits: true,
      level: 0,
      levels: 5,
      fontPt: 10.5,
      fill: 60,
      dropped: [],
      attempts: 1,
    };
    vi.mocked(api.profile).mockResolvedValue({
      profile: { ...emptyProfile(), firstName: "Ada", lastName: "Lovelace", email: "ada@example.com", phone: "+1 555 0100" },
      onboardingCompleted: true,
    });
    vi.mocked(api.previewCv).mockResolvedValue({ pdfBase64: btoa("pdf"), report, recipe, sourceRev: "source-1" });

    render(
      <CvStudio
        master={{
          ...emptyMaster,
          headline: "Mathematician",
          summary: "Wrote the first program.",
          experience: [{ id: "x1", company: "Acme", role: "Engineer", location: "", start: "", end: "", current: false, bullets: [{ id: "b1", text: "Shipped it" }] }],
        }}
        baseRecipe={recipe}
        seed={null}
        ensureSaved={async () => {}}
        onSaved={() => {}}
        onGoMaster={() => {}}
        onClearSeed={() => {}}
        onRefreshSource={async () => {}}
      />,
    );

    expect(await screen.findByRole("checkbox", { name: "Email · ada@example.com" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Name · Ada Lovelace" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Headline · Analyst" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Shipped it" })).toBeChecked();

    await user.click(screen.getByRole("checkbox", { name: "Email · ada@example.com" }));
    await user.click(screen.getByRole("checkbox", { name: "Shipped it" }));

    await waitFor(() => {
      const last = vi.mocked(api.previewCv).mock.lastCall?.[0];
      expect(last?.hidden).toEqual(expect.arrayContaining(["contact:email", "b1"]));
    });
  });

  it("saves only against the source shown in the studio preview", async () => {
    const user = userEvent.setup();
    const recipe: CvRecipe = {
      paper: "letter", font: "sans", accent: "ink", maxPages: 1,
      educationFirst: false, headline: "Engineer", summaryMode: "master", summaryText: "", hidden: [],
    };
    const report: FitReport = {
      engine: "test", paper: "letter", maxPages: 1, pages: 1,
      fits: true, level: 0, levels: 5, fontPt: 10.5, fill: 70, dropped: [], attempts: 1,
    };
    vi.mocked(api.profile).mockResolvedValue({ profile: emptyProfile(), onboardingCompleted: true });
    vi.mocked(api.previewCv).mockResolvedValue({ pdfBase64: btoa("pdf"), report, recipe, sourceRev: "shown-source" });
    vi.mocked(api.saveStudioCv).mockResolvedValue({ cv: cv({ id: "saved", kind: "generated" }), cvs: [], report });
    vi.mocked(api.cvFile).mockResolvedValue(null);

    render(
      <CvStudio
        master={{ ...emptyMaster, summary: "Current work" }}
        baseRecipe={recipe}
        seed={{ cvId: "saved", label: "Engineer", recipe }}
        ensureSaved={async () => {}}
        onSaved={() => {}}
        onGoMaster={() => {}}
        onClearSeed={() => {}}
        onRefreshSource={async () => {}}
      />,
    );

    await screen.findByTitle("CV preview");
    await waitFor(() => expect(screen.getByRole("button", { name: "Update this CV" })).toBeEnabled());
    expect(vi.mocked(api.previewCv).mock.lastCall?.[1]).toBeUndefined();
    await user.click(screen.getByRole("button", { name: "Update this CV" }));
    await waitFor(() => expect(vi.mocked(api.saveStudioCv)).toHaveBeenCalledWith(expect.objectContaining({ expectedSourceRev: "shown-source", replaceId: "saved" })));
  });

  it("blocks saving when the running bridge cannot identify the preview source", async () => {
    const recipe: CvRecipe = {
      paper: "letter", font: "sans", accent: "ink", maxPages: 1,
      educationFirst: false, headline: null, summaryMode: "master", summaryText: "", hidden: [],
    };
    const report: FitReport = {
      engine: "test", paper: "letter", maxPages: 1, pages: 1,
      fits: true, level: 0, levels: 5, fontPt: 10.5, fill: 70, dropped: [], attempts: 1,
    };
    vi.mocked(api.profile).mockResolvedValue({ profile: emptyProfile(), onboardingCompleted: true });
    vi.mocked(api.previewCv).mockResolvedValue({ pdfBase64: btoa("pdf"), report, recipe, sourceRev: "" });

    render(
      <CvStudio
        master={{ ...emptyMaster, summary: "Current work" }}
        baseRecipe={recipe}
        seed={null}
        ensureSaved={async () => {}}
        onSaved={() => {}}
        onGoMaster={() => {}}
        onClearSeed={() => {}}
        onRefreshSource={async () => {}}
      />,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("Restart Herald before editing CVs");
    expect(screen.getByRole("button", { name: "Save to my CVs" })).toBeDisabled();
  });
});
