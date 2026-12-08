import { makeStore } from "@clots/client-runtime";

/** The pages of Preferences, as its sidebar lists them. */
export type PreferencesPageName = "general" | "servers" | "projects";

/** Where Preferences is: closed or open, its page, and on Projects the group that it shows, if any. */
export interface PreferencesPlace {
  readonly open: boolean;
  readonly page: PreferencesPageName;
  /** The id that the group had when its page opened. Null shows the list of projects. */
  readonly groupId: string | null;
}

/** Holds where Preferences is, so the account menu, the project menu and New bot can each open it. */
export const preferencesPlace = makeStore<PreferencesPlace>({
  open: false,
  page: "general",
  groupId: null,
});

/** Opens Preferences on a page, or on Projects on the page of one group. */
export const openPreferences = (page: PreferencesPageName, groupId: string | null = null) =>
  preferencesPlace.set(() => ({ open: true, page, groupId }));

/** Shows another page of Preferences while it stays open. */
export const showPreferencesPage = (page: PreferencesPageName, groupId: string | null = null) =>
  preferencesPlace.set((place) => ({ ...place, page, groupId }));

/** Closes Preferences. It keeps its page, so the content does not change while it fades out. */
export const closePreferences = () => preferencesPlace.set((place) => ({ ...place, open: false }));
