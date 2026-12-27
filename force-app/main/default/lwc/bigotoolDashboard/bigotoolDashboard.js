import { LightningElement, wire, track } from "lwc";
import { NavigationMixin } from "lightning/navigation";
import { refreshApex } from "@salesforce/apex";
import { ShowToastEvent } from "lightning/platformShowToastEvent";
import getDashboard from "@salesforce/apex/BIGOTOOL_DashboardController.getDashboard";
import getOrgSettings from "@salesforce/apex/BIGOTOOL_DashboardController.getOrgSettings";
import saveOrgSettings from "@salesforce/apex/BIGOTOOL_DashboardController.saveOrgSettings";

const JOB_COLUMNS = [
  { label: "Configuration", fieldName: "configName", type: "text", wrapText: true },
  { label: "Job Type", fieldName: "jobType", type: "text", initialWidth: 120 },
  {
    label: "Status",
    fieldName: "status",
    type: "text",
    initialWidth: 120,
    cellAttributes: { class: { fieldName: "statusClass" } }
  },
  { label: "Processed", fieldName: "recordsProcessed", type: "number", initialWidth: 120 },
  { label: "Failed", fieldName: "recordsFailed", type: "number", initialWidth: 100 },
  {
    label: "Run Date/Time",
    fieldName: "runDateTime",
    type: "date",
    initialWidth: 180,
    typeAttributes: {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    }
  },
  { label: "Error", fieldName: "errorSummary", type: "text", wrapText: true }
];

const DEFAULT_SETTINGS = {
  masterSwitch: true,
  loggingEnabled: true,
  archivingEnabled: false,
  debugMode: false,
  maxBatchConcurrency: null
};

export default class BigotoolDashboard extends NavigationMixin(LightningElement) {
  @track data;
  jobColumns = JOB_COLUMNS;
  loading = true;
  error;
  wiredResult;

  @track showSettings = false;
  @track settings = { ...DEFAULT_SETTINGS };
  savingSettings = false;

  @wire(getDashboard)
  wired(result) {
    this.wiredResult = result;
    const { data, error } = result;
    if (data) {
      this.data = this.decorate(data);
      this.error = undefined;
    } else if (error) {
      this.error = this.reduceError(error);
      this.data = undefined;
    }
    this.loading = false;
  }

  decorate(raw) {
    const d = JSON.parse(JSON.stringify(raw));
    if (d.jobs && d.jobs.recent) {
      d.jobs.recent = d.jobs.recent.map((r) => ({
        ...r,
        statusClass: this.statusClass(r.status)
      }));
    }
    return d;
  }

  statusClass(status) {
    const s = (status || "").toLowerCase();
    if (s === "failed" || s === "error") {
      return "slds-text-color_error";
    }
    if (s === "success" || s === "completed") {
      return "slds-text-color_success";
    }
    return "";
  }

  handleCreateArchive() {
    this.navigateToTab("Archive_Config__c");
  }

  handleCreateFieldLog() {
    this.navigateToTab("Field_Log_Config__c");
  }

  handleOpenArchiveConfigs() {
    this.navigateToTab("Archive_Config__c");
  }

  handleOpenFieldLogs() {
    this.navigateToTab("Field_Log_Config__c");
  }

  navigateToTab(tabApiName) {
    this[NavigationMixin.Navigate]({
      type: "standard__objectPage",
      attributes: {
        objectApiName: tabApiName,
        actionName: "list"
      }
    });
  }

  handleRefresh() {
    this.loading = true;
    refreshApex(this.wiredResult).finally(() => {
      this.loading = false;
    });
  }

  async handleOpenSettings() {
    try {
      const settingsState = await getOrgSettings();
      this.settings = this.normalizeSettingsState(settingsState);
      this.showSettings = true;
    } catch (e) {
      this.dispatchEvent(
        new ShowToastEvent({
          title: "Unable to load settings",
          message: this.reduceError(e),
          variant: "error"
        })
      );
    }
  }

  handleCloseSettings() {
    this.showSettings = false;
  }

  handleToggleChange(event) {
    const field = event.target.dataset.field;
    this.settings = { ...this.settings, [field]: event.target.checked };
  }

  handleConcurrencyChange(event) {
    const value = event.target.value;
    this.settings = {
      ...this.settings,
      maxBatchConcurrency: value === "" ? null : Number(value)
    };
  }

  async handleSaveSettings() {
    this.savingSettings = true;
    try {
      const os = await saveOrgSettings({
        masterSwitch: !!this.settings.masterSwitch,
        loggingEnabled: !!this.settings.loggingEnabled,
        archivingEnabled: !!this.settings.archivingEnabled,
        debugMode: !!this.settings.debugMode,
        maxBatchConcurrency:
          this.settings.maxBatchConcurrency === null ||
          this.settings.maxBatchConcurrency === undefined ||
          this.settings.maxBatchConcurrency === ""
            ? null
            : this.settings.maxBatchConcurrency
      });
      this.settings = this.normalizeSettingsState(os);
      this.showSettings = false;
      this.dispatchEvent(
        new ShowToastEvent({
          title: "Settings saved",
          message: "BIGOTOOL global settings updated.",
          variant: "success"
        })
      );
      await refreshApex(this.wiredResult);
    } catch (e) {
      this.dispatchEvent(
        new ShowToastEvent({
          title: "Save failed",
          message: this.reduceError(e),
          variant: "error"
        })
      );
    } finally {
      this.savingSettings = false;
    }
  }

  get hasData() {
    return !!this.data && this.data.remoteSiteConfigured !== false;
  }

  get showRemoteSiteSetup() {
    return !!this.data && this.data.remoteSiteConfigured === false;
  }

  get config() {
    return this.data ? this.data.config : {};
  }

  get jobs() {
    return this.data ? this.data.jobs : {};
  }

  get toggles() {
    return this.data ? this.data.toggles : {};
  }

  get generatedAt() {
    return this.data ? this.data.generatedAt : null;
  }

  get requiredRemoteSiteUrl() {
    return this.data ? this.data.requiredRemoteSiteUrl : null;
  }

  get setupRemoteSiteComplete() {
    return !this.showRemoteSiteSetup;
  }

  get setupArchiveComplete() {
    return this.config && this.config.archiveTotal > 0;
  }

  get setupFieldLogComplete() {
    return this.config && this.config.logTotal > 0;
  }

  get setupMasterSwitchComplete() {
    return !!(this.toggles && this.toggles.masterSwitch);
  }

  get setupChecklistProgress() {
    const steps = [
      this.setupRemoteSiteComplete,
      this.setupMasterSwitchComplete,
      this.setupArchiveComplete,
      this.setupFieldLogComplete
    ];
    const complete = steps.filter(Boolean).length;
    return Math.round((complete / steps.length) * 100);
  }

  get setupChecklistComplete() {
    return this.setupChecklistProgress === 100;
  }

  get setupChecklistItems() {
    return [
      {
        id: "remote-site",
        label: "Configure the Metadata API Remote Site",
        detail: this.setupRemoteSiteComplete
          ? "Your current org domain is configured."
          : "Required before archive metadata and triggers can be generated.",
        complete: this.setupRemoteSiteComplete,
        badgeClass: this.setupRemoteSiteComplete
          ? "slds-badge slds-theme_success slds-m-right_x-small"
          : "slds-badge slds-theme_warning slds-m-right_x-small",
        statusLabel: this.setupRemoteSiteComplete ? "Done" : "Pending",
        actionLabel: this.setupRemoteSiteComplete ? "View status" : "Show setup steps"
      },
      {
        id: "master-switch",
        label: "Enable the BIGOTOOL master switch",
        detail: this.setupMasterSwitchComplete
          ? "Package automation is enabled."
          : "Enable automation before running archives or field history.",
        complete: this.setupMasterSwitchComplete,
        badgeClass: this.setupMasterSwitchComplete
          ? "slds-badge slds-theme_success slds-m-right_x-small"
          : "slds-badge slds-theme_warning slds-m-right_x-small",
        statusLabel: this.setupMasterSwitchComplete ? "Done" : "Pending",
        actionLabel: "Open settings"
      },
      {
        id: "archive",
        label: "Create an archive configuration",
        detail: this.setupArchiveComplete
          ? "At least one archive configuration exists."
          : "Choose an object, criteria, fields, and schedule.",
        complete: this.setupArchiveComplete,
        badgeClass: this.setupArchiveComplete
          ? "slds-badge slds-theme_success slds-m-right_x-small"
          : "slds-badge slds-theme_warning slds-m-right_x-small",
        statusLabel: this.setupArchiveComplete ? "Done" : "Pending",
        actionLabel: "Create archive"
      },
      {
        id: "field-history",
        label: "Create a field-history configuration",
        detail: this.setupFieldLogComplete
          ? "At least one field-history configuration exists."
          : "Choose fields to track and deploy the generated trigger.",
        complete: this.setupFieldLogComplete,
        badgeClass: this.setupFieldLogComplete
          ? "slds-badge slds-theme_success slds-m-right_x-small"
          : "slds-badge slds-theme_warning slds-m-right_x-small",
        statusLabel: this.setupFieldLogComplete ? "Done" : "Pending",
        actionLabel: "Track fields"
      }
    ];
  }

  handleSetupAction(event) {
    const action = event.currentTarget.dataset.action;
    if (action === "remote-site") {
      this.scrollToRemoteSiteSetup();
    } else if (action === "master-switch") {
      this.handleOpenSettings();
    } else if (action === "archive") {
      this.handleCreateArchive();
    } else {
      this.handleCreateFieldLog();
    }
  }

  scrollToRemoteSiteSetup() {
    const section = this.template.querySelector("[data-remote-site-section]");
    if (section) {
      section.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  get hasRecentJobs() {
    return this.data && this.data.jobs && this.data.jobs.recent && this.data.jobs.recent.length > 0;
  }

  get hasTypeStats() {
    return this.data && this.data.jobs && this.data.jobs.byType && this.data.jobs.byType.length > 0;
  }

  get successRate() {
    const j = this.jobs;
    if (!j || !j.totalRuns) {
      return "—";
    }
    const rate = (j.successRuns / j.totalRuns) * 100;
    return `${rate.toFixed(0)}%`;
  }

  get masterSwitchLabel() {
    return this.toggles && this.toggles.masterSwitch ? "ON" : "OFF";
  }

  get masterSwitchClass() {
    const base = "slds-badge slds-m-left_x-small ";
    return base + (this.toggles && this.toggles.masterSwitch ? "slds-theme_success" : "slds-theme_error");
  }

  get loggingLabel() {
    return this.toggles && this.toggles.loggingEnabled ? "Enabled" : "Disabled";
  }

  get archivingLabel() {
    return this.toggles && this.toggles.archivingEnabled ? "Enabled" : "Disabled";
  }

  get loggingClass() {
    return this.pillClass(this.toggles && this.toggles.loggingEnabled);
  }

  get archivingClass() {
    return this.pillClass(this.toggles && this.toggles.archivingEnabled);
  }

  pillClass(on) {
    const base = "slds-badge ";
    return base + (on ? "slds-theme_success" : "slds-theme_warning");
  }

  normalizeSettingsState(settingsState) {
    return {
      ...DEFAULT_SETTINGS,
      ...(settingsState || {})
    };
  }

  reduceError(error) {
    if (Array.isArray(error && error.body)) {
      return error.body.map((e) => e.message).join(", ");
    }
    if (error && error.body && error.body.message) {
      return error.body.message;
    }
    if (error && typeof error.message === "string") {
      return error.message;
    }
    return "Unable to load the dashboard.";
  }
}
