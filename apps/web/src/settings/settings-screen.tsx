import { hasCapabilityForRole } from "@polaris/domain/authorization/capabilities";
import ChevronRightIcon from "lucide-react/dist/esm/icons/chevron-right";
import {
  type MouseEvent,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { Block } from "@/ui/block";
import { SUPPORT_CLASS } from "@/ui/title-class";
import {
  isMarkedEntry,
  pushAddress,
  replaceAddress,
  useAddress,
} from "../app-shell/address";
import { lazyScreen } from "../app-shell/lazy-screen";
import {
  addressWithTab,
  listedTabs,
  namesTab,
  requestedTab,
  type ScreenTab,
  SETTINGS_TITLE,
} from "../app-shell/navigation-model";
import { ScreenTabs, type TabPanel } from "../app-shell/screen-tabs";
import type { TitleBack } from "../app-shell/screen-title";
import { canManageBilling } from "../lib/billing-access";
import { useCurrentOrganization } from "../lib/current-organization";
import { quantityText } from "../lib/count-text";
import { isPlainClick } from "../lib/plain-click";
import { orpcClient } from "../lib/orpc";
import { planRead } from "../lib/plan-read";
import { readWithRetry } from "../lib/read-with-retry";
import { planHeadline } from "../subscription/subscription-model";
import { useIsMobile } from "../lib/use-mobile";
import { AppVersionLine } from "./app-version-line";
import { settingsTabsShown } from "./settings-tabs";

/** The measure of a tab of text or of a form, the one of the Ajuda: a field or a line past it is a strip of 900 px at 1280. */
const READING_WIDTH = "max-w-read";

/** Each tab is its own chunk, as each screen was. */
const PANELS: Readonly<Record<string, TabPanel>> = {
  assinatura: {
    className: READING_WIDTH,
    Screen: lazyScreen(() =>
      import("../subscription/subscription-page").then((module) => ({
        default: module.SubscriptionPage,
      }))
    ),
    value: "assinatura",
  },
  "catalogo-publico": {
    Screen: lazyScreen(() =>
      import("../catalog/public-catalog-page").then((module) => ({
        default: module.PublicCatalogPage,
      }))
    ),
    value: "catalogo-publico",
  },
  estoque: {
    className: READING_WIDTH,
    Screen: lazyScreen(() =>
      import("./stock-alert-tab").then((module) => ({
        default: module.StockAlertTab,
      }))
    ),
    value: "estoque",
  },
  "formas-de-receber": {
    Screen: lazyScreen(() =>
      import("../payment-profiles/payment-profiles-page").then((module) => ({
        default: module.PaymentProfilesPage,
      }))
    ),
    value: "formas-de-receber",
  },
  "seus-dados": {
    className: READING_WIDTH,
    Screen: lazyScreen(() =>
      import("../data-export/data-export-page").then((module) => ({
        default: module.DataExportPage,
      }))
    ),
    value: "seus-dados",
  },
};

/** What a row of the phone's list says under its name, by the value of its tab; a row whose read has not answered has none. */
export type SettingsRowStates = Readonly<Record<string, string>>;

type Reader = (
  organizationId: string,
  isCurrent: () => boolean
) => Promise<string>;

function profilesText(count: number): string {
  if (count === 0) {
    return "Nenhuma forma de receber";
  }
  return quantityText(count, "forma", "formas");
}

const READERS: Readonly<Record<string, Reader>> = {
  // the list is read once when drawn, so a reading kept for up to 10 s would name the plan from before a change just made
  assinatura: async (organizationId) =>
    planHeadline(
      await planRead.get(organizationId, { fresh: true }),
      new Date()
    ).title,
  "catalogo-publico": async (organizationId, isCurrent) => {
    const setup = await readWithRetry(
      (signal) =>
        orpcClient.publicCatalog.setup({ organizationId }, { signal }),
      { isCurrent }
    );
    return setup.enabled && setup.profile?.published ? "Ligado" : "Desligado";
  },
  "formas-de-receber": async (organizationId, isCurrent) => {
    const { profiles } = await readWithRetry(
      (signal) =>
        orpcClient.paymentProfile.list(
          { organizationId, status: "active" },
          { signal }
        ),
      { isCurrent }
    );
    return profilesText(profiles.length);
  },
};

/**
 * The state each row of the list of Configurações says (Plano Free, Ligado, 2 perfis), read once when the list is
 * drawn. The three reads try again on a transient failure (the plan one through the shared `planRead`); a read that
 * fails for good (offline, refused) leaves its row with the name alone: a state said wrong is worse than
 * none, and the tab itself says what is the matter.
 */
export function useSettingsRowStates(
  organizationId: string,
  tabs: readonly string[]
): SettingsRowStates {
  const [states, setStates] = useState<SettingsRowStates>({});
  const wanted = tabs.join(",");
  useEffect(() => {
    let current = true;
    setStates({});
    for (const tab of wanted.split(",")) {
      READERS[tab]?.(organizationId, () => current)
        .then((text) => {
          if (current) {
            setStates((previous) => ({ ...previous, [tab]: text }));
          }
        })
        .catch(() => undefined);
    }
    return () => {
      current = false;
    };
  }, [organizationId, wanted]);
  return states;
}

const SETTINGS_ADDRESS = "/configuracoes";

/** Marks the history step a row of the list added, so "Voltar" knows the list is the step before it. */
const FROM_LIST = "polarisSettingsFromList";

const MENU_ROW =
  "flex min-h-12 items-center justify-between gap-3 px-4 py-2 font-medium text-sm";

/** Where the focus goes on the next screen of the phone. */
interface PhoneFocus {
  /** A row was pressed: the tab's screen takes the focus on its "Voltar". */
  entering: boolean;
  /** The tab the person came from, by a row or by "Voltar": its row takes the focus when the list is drawn again. */
  row: string | null;
}

/** A plain click on a link of the phone is handled by the screen; a click to open elsewhere goes on as a link. */
function opensInPlace(event: MouseEvent<HTMLAnchorElement>): boolean {
  if (!isPlainClick(event)) {
    return false;
  }
  event.preventDefault();
  return true;
}

function useSettingsBack(
  focus: RefObject<PhoneFocus>,
  active: boolean
): TitleBack {
  const back = useRef<HTMLAnchorElement>(null);
  const { search } = useAddress();
  const open = requestedTab("settings", search).value;
  useEffect(() => {
    if (!active) {
      return;
    }
    focus.current.row = open;
    if (focus.current.entering) {
      focus.current.entering = false;
      back.current?.focus();
    }
  }, [active, focus, open]);
  const leave = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (opensInPlace(event)) {
        focus.current.row = open;
        if (isMarkedEntry(FROM_LIST)) {
          window.history.back();
        } else {
          replaceAddress(SETTINGS_ADDRESS);
        }
      }
    },
    [focus, open]
  );
  return {
    href: SETTINGS_ADDRESS,
    label: "Voltar para Configurações",
    onClick: leave,
    ref: back,
  };
}

function SettingsRow({
  focus,
  state,
  tab,
}: {
  focus: RefObject<PhoneFocus>;
  /** What the tab is now (Plano Free, Ligado, 2 perfis), once it is known. */
  state: string | undefined;
  tab: ScreenTab;
}) {
  const href = addressWithTab(SETTINGS_ADDRESS, "settings", tab.value, true);
  const stateId = useId();
  const open = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (opensInPlace(event)) {
        focus.current.entering = true;
        focus.current.row = tab.value;
        pushAddress(href, FROM_LIST);
      }
    },
    [focus, href, tab.value]
  );
  return (
    <a
      aria-describedby={state ? stateId : undefined}
      className={`${MENU_ROW} focus-ring hover:bg-muted/60 focus-visible:-outline-offset-3`}
      data-settings-row={tab.value}
      href={href}
      onClick={open}
    >
      <span className="grid min-w-0 gap-0.5">
        <span data-settings-label="">{tab.label}</span>
        {state ? (
          <span
            aria-hidden="true"
            className={cn("font-normal", SUPPORT_CLASS)}
            id={stateId}
          >
            {state}
          </span>
        ) : null}
      </span>
      <ChevronRightIcon
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground"
      />
    </a>
  );
}

/**
 * The list of Configurações on a phone: the tabs this person has, each row opening its tab as a step of the history, so
 * "voltar" of the browser comes back to the list as "Voltar" of the screen does.
 */
function SettingsMenu({
  focus,
  panels,
}: {
  focus: RefObject<PhoneFocus>;
  panels: readonly TabPanel[];
}) {
  const root = useRef<HTMLDivElement>(null);
  const { organizationId } = useCurrentOrganization();
  const tabs = listedTabs(
    "settings",
    panels.map((panel) => panel.value)
  );
  const states = useSettingsRowStates(
    organizationId,
    tabs.map((tab) => tab.value)
  );
  useEffect(() => {
    const from = focus.current.row;
    focus.current.row = null;
    if (from) {
      root.current
        ?.querySelector<HTMLElement>(
          `[data-settings-row="${CSS.escape(from)}"]`
        )
        ?.focus();
    }
  }, [focus]);
  return (
    <div ref={root}>
      <Block className="gap-0 py-0" variant="plain">
        <ul
          aria-label={SETTINGS_TITLE}
          className="-mx-(--card-spacing) divide-y divide-border"
        >
          {tabs.map((tab) => (
            <li key={tab.value}>
              <SettingsRow focus={focus} state={states[tab.value]} tab={tab} />
            </li>
          ))}
        </ul>
      </Block>
    </div>
  );
}

/**
 * Configurações da loja (map of navigation, § 1): Formas de receber and Catálogo público, Assinatura only with
 * `billing:manage` and the self-service on (AS-19), and Seus dados only with `organization:export`. Senha and
 * Aparelhos are Minha conta. A tab the address names is drawn even without its condition (an old link to
 * `/subscription`): its screen says itself what this person cannot do there, as it did as a page of its own.
 */
export function SettingsScreen() {
  const { billingSelfService, organization } = useCurrentOrganization();
  const phone = useIsMobile();
  const focus = useRef<PhoneFocus>({ entering: false, row: null });
  const { search } = useAddress();
  const settingsBack = useSettingsBack(
    focus,
    phone && namesTab("settings", search)
  );
  const asked = requestedTab("settings", search).value;
  const shows = settingsTabsShown({
    billing: canManageBilling(billingSelfService, organization.role),
    dataExport: hasCapabilityForRole(organization.role, "organization:export"),
  });
  const panels = Object.entries(PANELS)
    .filter(([value]) => shows[value] || value === asked)
    .map(([, panel]) => panel);
  const phoneTabs = phone
    ? {
        back: settingsBack,
        menu: <SettingsMenu focus={focus} panels={panels} />,
        showMenu: !namesTab("settings", search),
      }
    : undefined;
  return (
    <>
      <ScreenTabs
        label={SETTINGS_TITLE}
        panels={panels}
        phone={phoneTabs}
        screen="settings"
        title={SETTINGS_TITLE}
      />
      <AppVersionLine />
    </>
  );
}
