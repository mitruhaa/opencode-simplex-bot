import fs from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildEnvFileContent,
  ensureRuntimeConfigForStart,
  getWizardServerVersionDefault,
  pickServerPassword,
  validateRuntimeEnvValues,
} from "../../src/runtime/bootstrap.js";
import { t } from "../../src/i18n/index.js";
import { setRuntimeMode } from "../../src/runtime/mode.js";
import { createTestHome } from "../helpers/test-environment.js";

const ENV_EXAMPLE_CONTENT = fs.readFileSync(path.resolve(process.cwd(), ".env.example"), "utf-8");

describe("runtime/bootstrap", () => {
  it("validates required runtime env values", () => {
    const result = validateRuntimeEnvValues({
      OPENCODE_MODEL_PROVIDER: "opencode",
      OPENCODE_MODEL_ID: "big-pickle",
    });

    expect(result).toEqual({ isValid: true });
  });

  it("fails validation when required model values are missing", () => {
    const result = validateRuntimeEnvValues({
    });

    expect(result.isValid).toBe(false);
    expect(result.reason).toContain("OPENCODE_MODEL_PROVIDER");
  });

  it("falls back to flat updates when template is unavailable", () => {
    const existingContent = [
      "CUSTOM_FLAG=enabled",
      "BOT_LOCALE=en",
      "OPENCODE_SERVER_USERNAME=old-user",
      "OPENCODE_SERVER_PASSWORD=old-password",
      "OPENCODE_API_URL=http://localhost:4096",
      "OPENCODE_MODEL_PROVIDER=old-provider",
      "OPENCODE_MODEL_ID=old-model",
      "",
    ].join("\n");

    const updated = buildEnvFileContent(existingContent, {
      BOT_LOCALE: "ru",
      OPENCODE_SERVER_VERSION: "v1",
      OPENCODE_SERVER_USERNAME: "new-user",
      OPENCODE_MODEL_PROVIDER: "old-provider",
      OPENCODE_MODEL_ID: "old-model",
    });

    expect(updated).toContain("CUSTOM_FLAG=enabled");
    expect(updated).toContain("OPENCODE_SERVER_USERNAME=new-user");
    expect(updated).not.toContain("OPENCODE_SERVER_PASSWORD=");
    expect(updated).toContain("BOT_LOCALE=ru");
    expect(updated).toContain("OPENCODE_SERVER_VERSION=v1");
    expect(updated).not.toContain("OPENCODE_API_URL=");
    expect(updated).toContain("OPENCODE_MODEL_PROVIDER=old-provider");
    expect(updated).toContain("OPENCODE_MODEL_ID=old-model");
  });

  it("writes onion mode and relays into the template's SimpleX section", () => {
    const updated = buildEnvFileContent(
      "",
      {
        BOT_LOCALE: "en",
        ONION_MODE: "true",
        TOR_SOCKS_PROXY: "127.0.0.1:9150",
        SIMPLEX_SMP_SERVERS: "smp://fp:pw@a.onion",
        SIMPLEX_XFTP_SERVERS: "xftp://fp:pw@b.onion",
        OPENCODE_SERVER_VERSION: "v2",
        OPENCODE_SERVER_USERNAME: "opencode",
        OPENCODE_MODEL_PROVIDER: "opencode",
        OPENCODE_MODEL_ID: "big-pickle",
      },
      ENV_EXAMPLE_CONTENT,
    );

    expect(updated).toContain("\nONION_MODE=true\n");
    expect(updated).toContain("\nTOR_SOCKS_PROXY=127.0.0.1:9150\n");
    expect(updated).toContain("\nSIMPLEX_SMP_SERVERS=smp://fp:pw@a.onion\n");
    expect(updated).toContain("\nSIMPLEX_XFTP_SERVERS=xftp://fp:pw@b.onion\n");
    expect(updated.indexOf("ONION_MODE=true")).toBeLessThan(updated.indexOf("OPENCODE_SERVER_VERSION=v2"));
  });

  it("builds env from template and keeps comments and section order", () => {
    const updated = buildEnvFileContent(
      "",
      {
        BOT_LOCALE: "ru",
        OPENCODE_SERVER_VERSION: "v1",
        OPENCODE_SERVER_USERNAME: "opencode",
        OPENCODE_MODEL_PROVIDER: "opencode",
        OPENCODE_MODEL_ID: "big-pickle",
      },
      ENV_EXAMPLE_CONTENT,
    );

    expect(updated).toContain("# Onion mode (optional, default: false).");
    expect(updated).toContain("# SIMPLEX_SMP_SERVERS=");
    expect(updated).toContain("# OPENCODE_API_URL=http://localhost:4096");
    expect(updated).toContain("OPENCODE_SERVER_USERNAME=opencode");
    expect(updated).toContain("# OPENCODE_SERVER_PASSWORD=");
    expect(updated).toContain("BOT_LOCALE=ru");

    expect(updated.indexOf("# Onion mode (optional, default: false).")).toBeLessThan(
      updated.indexOf("OPENCODE_SERVER_VERSION=v1"),
    );
    expect(updated.indexOf("# Bot locale: supported locale code (default: en)")).toBeLessThan(
      updated.indexOf("BOT_LOCALE=ru"),
    );
  });

  it("preserves existing values for template keys outside the wizard", () => {
    const existingContent = [
      "LOG_LEVEL=debug",
      "CUSTOM_FEATURE_FLAG=true",
      "OPEN_BROWSER_ROOTS=C:/Repos, D:/Work",
      "",
    ].join("\n");

    const updated = buildEnvFileContent(
      existingContent,
      {
        BOT_LOCALE: "en",
        OPENCODE_SERVER_VERSION: "v1",
        OPENCODE_SERVER_USERNAME: "opencode",
        OPENCODE_MODEL_PROVIDER: "opencode",
        OPENCODE_MODEL_ID: "big-pickle",
      },
      ENV_EXAMPLE_CONTENT,
    );

    expect(updated).toContain("LOG_LEVEL=debug");
    expect(updated).toContain("CUSTOM_FEATURE_FLAG=true");
    expect(updated).toContain("OPEN_BROWSER_ROOTS=C:/Repos, D:/Work");
    expect(updated).not.toContain("# LOG_LEVEL=info");
    expect(updated).not.toContain("# OPEN_BROWSER_ROOTS=");
  });

  it("writes the OpenCode server version chosen in the wizard", () => {
    const updated = buildEnvFileContent(
      ["OPENCODE_SERVER_VERSION=v1", ""].join("\n"),
      {
        BOT_LOCALE: "en",
        OPENCODE_SERVER_VERSION: "v2",
        OPENCODE_SERVER_USERNAME: "opencode",
        OPENCODE_SERVER_PASSWORD: "service-password",
        OPENCODE_MODEL_PROVIDER: "opencode",
        OPENCODE_MODEL_ID: "big-pickle",
      },
      ENV_EXAMPLE_CONTENT,
    );

    expect(updated).toContain("OPENCODE_SERVER_VERSION=v2");
    expect(updated).not.toContain("OPENCODE_SERVER_VERSION=v1");
    expect(updated).toContain("OPENCODE_SERVER_PASSWORD=service-password");
  });

  it("offers V2 on a first setup and the saved version on a re-run", () => {
    expect(getWizardServerVersionDefault(null)).toBe("v2");
    expect(getWizardServerVersionDefault("OPENCODE_SERVER_VERSION=v2\n")).toBe("v2");
    expect(getWizardServerVersionDefault("OPENCODE_SERVER_VERSION=v1\n")).toBe("v1");
    expect(getWizardServerVersionDefault("BOT_LOCALE=en\n")).toBe("v1");
  });

  it("keeps the saved server password when the answer is empty", () => {
    expect(pickServerPassword("", "saved-password")).toBe("saved-password");
    expect(pickServerPassword("new-password", "saved-password")).toBe("new-password");
    expect(pickServerPassword("", undefined)).toBeUndefined();
  });

  it("keeps optional template placeholders when wizard clears previous optional values", () => {
    const existingContent = [
      "OPENCODE_API_URL=https://example.com",
      "OPENCODE_SERVER_PASSWORD=old-password",
      "",
    ].join("\n");

    const updated = buildEnvFileContent(
      existingContent,
      {
        BOT_LOCALE: "en",
        OPENCODE_SERVER_VERSION: "v1",
        OPENCODE_SERVER_USERNAME: "opencode",
        OPENCODE_MODEL_PROVIDER: "opencode",
        OPENCODE_MODEL_ID: "big-pickle",
      },
      ENV_EXAMPLE_CONTENT,
    );

    expect(updated).toContain("# OPENCODE_API_URL=http://localhost:4096");
    expect(updated).toContain("# OPENCODE_SERVER_PASSWORD=");
    expect(updated).not.toContain("OPENCODE_API_URL=https://example.com");
    expect(updated).not.toContain("OPENCODE_SERVER_PASSWORD=old-password");
  });

  it("appends custom existing keys after the template", () => {
    const existingContent = ["CUSTOM_FLAG=enabled", "ANOTHER_CUSTOM=1", "LOG_LEVEL=debug", ""].join(
      "\n",
    );

    const updated = buildEnvFileContent(
      existingContent,
      {
        BOT_LOCALE: "en",
        OPENCODE_SERVER_VERSION: "v1",
        OPENCODE_SERVER_USERNAME: "opencode",
        OPENCODE_MODEL_PROVIDER: "opencode",
        OPENCODE_MODEL_ID: "big-pickle",
      },
      ENV_EXAMPLE_CONTENT,
    );

    expect(updated).toContain("LOG_LEVEL=debug");
    expect(updated).toContain("CUSTOM_FLAG=enabled");
    expect(updated).toContain("ANOTHER_CUSTOM=1");
    expect(updated.lastIndexOf("# TTS_VOICE=alloy")).toBeLessThan(
      updated.lastIndexOf("CUSTOM_FLAG=enabled"),
    );
    expect(updated.trimEnd().endsWith("ANOTHER_CUSTOM=1")).toBe(true);
  });
});

describe("runtime/bootstrap installed configuration", () => {
  let tempHome: string;
  let stdinTtyDescriptor: PropertyDescriptor | undefined;
  let stdoutTtyDescriptor: PropertyDescriptor | undefined;

  beforeEach(async () => {
    tempHome = await createTestHome("opencode-simplex-bootstrap-");
    stdinTtyDescriptor = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
    stdoutTtyDescriptor = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
    Object.defineProperty(process.stdin, "isTTY", { configurable: true, value: false });
    Object.defineProperty(process.stdout, "isTTY", { configurable: true, value: false });
    vi.stubEnv("OPENCODE_SIMPLEX_HOME", tempHome);
    vi.stubEnv("OPENCODE_MODEL_PROVIDER", "process-provider");
    vi.stubEnv("OPENCODE_MODEL_ID", "process-model");
    vi.stubEnv("OPENCODE_API_URL", "");
    vi.stubEnv("BOT_LOCALE", "en");
    setRuntimeMode("installed");
  });

  afterEach(async () => {
    if (stdinTtyDescriptor) {
      Object.defineProperty(process.stdin, "isTTY", stdinTtyDescriptor);
    } else {
      Reflect.deleteProperty(process.stdin, "isTTY");
    }
    if (stdoutTtyDescriptor) {
      Object.defineProperty(process.stdout, "isTTY", stdoutTtyDescriptor);
    } else {
      Reflect.deleteProperty(process.stdout, "isTTY");
    }
    vi.unstubAllEnvs();
    delete process.env.OPENCODE_SIMPLEX_RUNTIME_MODE;
    await rm(tempHome, { recursive: true, force: true });
  });

  it("accepts required values from process.env without an .env file", async () => {
    await ensureRuntimeConfigForStart();

    expect(fs.existsSync(path.join(tempHome, ".env"))).toBe(false);
    expect(fs.existsSync(path.join(tempHome, "settings.json"))).toBe(false);
  });

  it("merges .env values with process.env taking precedence", async () => {
    delete process.env.OPENCODE_MODEL_PROVIDER;
    delete process.env.OPENCODE_MODEL_ID;
    await writeFile(
      path.join(tempHome, ".env"),
      [
        "OPENCODE_API_URL=",
        "OPENCODE_MODEL_PROVIDER=file-provider",
        "OPENCODE_MODEL_ID=file-model",
        "",
      ].join("\n"),
      "utf-8",
    );

    await ensureRuntimeConfigForStart();

    expect(fs.existsSync(path.join(tempHome, "settings.json"))).toBe(false);
  });

  it("rejects an invalid process.env value even when .env is valid", async () => {
    vi.stubEnv("OPENCODE_API_URL", "not a url");
    await writeFile(
      path.join(tempHome, ".env"),
      [
        "OPENCODE_API_URL=http://localhost:4096",
        "OPENCODE_MODEL_PROVIDER=file-provider",
        "OPENCODE_MODEL_ID=file-model",
        "",
      ].join("\n"),
      "utf-8",
    );

    await expect(ensureRuntimeConfigForStart()).rejects.toThrow(
      "Interactive wizard requires a TTY terminal",
    );
    expect(fs.existsSync(path.join(tempHome, "settings.json"))).toBe(false);
  });

  it("does not create settings.json when a readable backup exists", async () => {
    const backupPath = path.join(tempHome, "settings.json.bak");
    const backupContent = JSON.stringify({ currentProject: "proj-1" });
    await writeFile(backupPath, backupContent, "utf-8");

    await ensureRuntimeConfigForStart();

    expect(fs.existsSync(path.join(tempHome, "settings.json"))).toBe(false);
    await expect(readFile(backupPath, "utf-8")).resolves.toBe(backupContent);
  });

  it("does not create settings.json when the backup is unreadable", async () => {
    const backupPath = path.join(tempHome, "settings.json.bak");
    const backupContent = '{"currentProject":';
    await writeFile(backupPath, backupContent, "utf-8");

    await ensureRuntimeConfigForStart();

    expect(fs.existsSync(path.join(tempHome, "settings.json"))).toBe(false);
    await expect(readFile(backupPath, "utf-8")).resolves.toBe(backupContent);
  });

  it("wizard saved copy names the env file and not settings.json", () => {
    const message = t("runtime.wizard.saved", { envPath: path.join(tempHome, ".env") });

    expect(message).toContain(path.join(tempHome, ".env"));
    expect(message).not.toMatch(/settings\.json/);
  });
});
