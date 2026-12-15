const OWNER = "DennerItba";
const REPOSITORY = "open-insights";
const RELEASES_API = `https://api.github.com/repos/${OWNER}/${REPOSITORY}/releases/latest`;
const RELEASES_PAGE = `https://github.com/${OWNER}/${REPOSITORY}/releases/latest`;

function normalizeVersion(value) {
  const match = String(value || "").trim().replace(/^v/i, "").match(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  if (!match) return null;
  return { text: match[0], parts: match.slice(1).map(Number) };
}

function compareVersions(left, right) {
  const a = normalizeVersion(left);
  const b = normalizeVersion(right);
  if (!a || !b) return 0;
  for (let index = 0; index < 3; index += 1) {
    if (a.parts[index] > b.parts[index]) return 1;
    if (a.parts[index] < b.parts[index]) return -1;
  }
  return 0;
}

export function createAppUpdateChecker({
  fetchImpl = globalThis.fetch,
  cacheTtlMs = 15 * 60 * 1000,
  now = () => Date.now(),
} = {}) {
  let cachedRelease = null;
  let cacheExpiresAt = 0;
  let pendingRequest = null;

  async function fetchLatestRelease() {
    if (pendingRequest) return pendingRequest;
    pendingRequest = (async () => {
      const response = await fetchImpl(RELEASES_API, {
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "WDTECH-Fiscal-Manager",
        },
        signal: AbortSignal.timeout(8000),
      });
      if (response.status === 404) {
        const err = new Error("Nenhuma versão estável publicada ainda no GitHub.");
        err.code = "NO_STABLE_RELEASE";
        throw err;
      }
      if (!response.ok) throw new Error(`GitHub Releases respondeu HTTP ${response.status}.`);
      const release = await response.json();
      if (release?.draft || release?.prerelease) throw new Error("A versão publicada não é uma release estável.");

      const version = normalizeVersion(release?.tag_name);
      if (!version) throw new Error("A release mais recente não possui uma versão semântica válida.");

      const expectedAssetName = `WDTECH-Fiscal-Manager-Setup-${version.text}.exe`;
      const asset = Array.isArray(release.assets)
        ? release.assets.find((item) => item?.name === expectedAssetName && typeof item.browser_download_url === "string")
        : null;
      const downloadUrl = asset?.browser_download_url || null;
      const validDownloadUrl =
        downloadUrl && downloadUrl.startsWith(`https://github.com/${OWNER}/${REPOSITORY}/releases/download/`)
          ? downloadUrl
          : null;

      const releaseUrl =
        typeof release.html_url === "string" &&
        release.html_url.startsWith(`https://github.com/${OWNER}/${REPOSITORY}/releases/tag/`)
          ? release.html_url
          : RELEASES_PAGE;

      return {
        latestVersion: version.text,
        downloadUrl: validDownloadUrl,
        releaseUrl,
        releaseNotes: String(release.body || "").slice(0, 4000),
        publishedAt: release.published_at || null,
        assetSize: Number.isFinite(Number(asset?.size)) ? Number(asset.size) : null,
      };
    })();

    try {
      const release = await pendingRequest;
      cachedRelease = release;
      cacheExpiresAt = now() + cacheTtlMs;
      return release;
    } finally {
      pendingRequest = null;
    }
  }

  return async function checkForAppUpdate(currentVersion, { force = false } = {}) {
    const current = normalizeVersion(currentVersion);
    const checkedAt = new Date(now()).toISOString();
    const repository = `${OWNER}/${REPOSITORY}`;

    if (!current) {
      return {
        currentVersion: String(currentVersion || "desconhecida"),
        latestVersion: null,
        updateAvailable: false,
        downloadUrl: null,
        releaseUrl: RELEASES_PAGE,
        releaseNotes: "",
        publishedAt: null,
        checkedAt,
        repository,
        errorReason: "Versão local inválida.",
        checkFailed: true,
      };
    }

    let release;
    try {
      release = !force && cachedRelease && now() < cacheExpiresAt ? cachedRelease : await fetchLatestRelease();
    } catch (error) {
      const isNoRelease = error && typeof error === "object" && "code" in error && error.code === "NO_STABLE_RELEASE";
      return {
        currentVersion: current.text,
        latestVersion: null,
        updateAvailable: false,
        downloadUrl: null,
        releaseUrl: RELEASES_PAGE,
        releaseNotes: "",
        publishedAt: null,
        checkedAt,
        repository,
        errorReason: error instanceof Error ? error.message : "Não foi possível consultar o GitHub.",
        noStableRelease: Boolean(isNoRelease),
        checkFailed: !isNoRelease,
      };
    }

    const updateAvailable = Boolean(release.downloadUrl && compareVersions(release.latestVersion, current.text) > 0);
    return {
      currentVersion: current.text,
      ...release,
      updateAvailable,
      message: updateAvailable ? "Existe uma atualização disponível" : null,
      checkedAt,
      repository,
      errorReason: null,
      checkFailed: false,
    };
  };
}
