use plist::{Dictionary, Value};
use std::{
    fs, io,
    path::{Path, PathBuf},
    process::Command,
    time::UNIX_EPOCH,
};

const LABEL: &str = "com.pranav.herald.bridge";

fn launch_domain() -> String {
    format!("gui/{}", unsafe { libc::geteuid() })
}

fn agent_config(home: &Path) -> PathBuf {
    home.join("Library/LaunchAgents")
        .join(format!("{LABEL}.plist"))
}

fn launchctl(args: &[&str]) -> io::Result<std::process::Output> {
    Command::new("/bin/launchctl").args(args).output()
}

fn checked_launchctl(args: &[&str]) -> io::Result<()> {
    let output = launchctl(args)?;
    if output.status.success() {
        return Ok(());
    }
    Err(io::Error::other(
        String::from_utf8_lossy(&output.stderr).trim().to_owned(),
    ))
}

pub fn stop() -> Result<(), Box<dyn std::error::Error>> {
    let home = std::env::var("HOME")?;
    let service = format!("{}/{LABEL}", launch_domain());
    if launchctl(&["print", &service])?.status.success() {
        checked_launchctl(&["bootout", &service])?;
    }
    // Stop automatic startup at login until the user opens Herald again.
    match fs::remove_file(agent_config(Path::new(&home))) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(err.into()),
    }
}

pub fn start(
    runtime: &Path,
    node_override: Option<&Path>,
) -> Result<(), Box<dyn std::error::Error>> {
    let runtime = runtime.canonicalize()?;
    // Launch agents need a stable path after the app exits and at next login.
    if runtime.starts_with("/Volumes")
        || runtime
            .components()
            .any(|part| part.as_os_str() == "AppTranslocation")
    {
        return Err(
            io::Error::other("Move Herald to Applications to run background scans.").into(),
        );
    }
    let home = std::env::var("HOME")?;
    let agents = Path::new(&home).join("Library/LaunchAgents");
    let logs = Path::new(&home).join("Library/Logs/Herald");
    fs::create_dir_all(&agents)?;
    fs::create_dir_all(&logs)?;
    let config = agent_config(Path::new(&home));
    let domain = launch_domain();
    let service = format!("{domain}/{LABEL}");
    let loaded = launchctl(&["print", &service])?.status.success();

    let revision = fs::metadata(std::env::current_exe()?)?
        .modified()?
        .duration_since(UNIX_EPOCH)?
        .as_nanos()
        .to_string();
    let mut env = Dictionary::new();
    for (name, value) in std::env::vars() {
        // Match the foreground bridge's supported overrides without copying
        // unrelated shell variables or credentials into the LaunchAgent plist.
        if matches!(
            name.as_str(),
            "HERALD_DATA"
                | "PROJECT_X_DATA"
                | "CAREER_OPS_ROOT"
                | "HERALD_DB"
                | "PROJECT_X_DB"
                | "HERALD_BRIDGE_PORT"
                | "PROJECT_X_BRIDGE_PORT"
                | "HERALD_BROWSER_BIN"
                | "PROJECT_X_BROWSER_BIN"
                | "HERALD_OBSCURA_BIN"
                | "PROJECT_X_OBSCURA_BIN"
                | "CAREER_OPS_CODE_ROOT"
                | "CAREER_OPS_PORTALS"
                | "CAREER_OPS_PIPELINE"
                | "CAREER_OPS_SCAN_HISTORY"
        ) {
            env.insert(name, Value::String(value));
        }
    }
    let path = std::env::var("PATH").unwrap_or_default();
    env.insert(
        "PATH".into(),
        format!(
            "{}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
            path.trim_matches(':')
        )
        .trim_start_matches(':')
        .into(),
    );
    env.insert("HERALD_MANAGED_BRIDGE".into(), "1".into());
    env.insert("HERALD_BUNDLE_REVISION".into(), revision.into());

    let node = match node_override {
        Some(path) => path.canonicalize()?,
        None => runtime.join("node/bin/node"),
    };
    let script = runtime.join("bridge/server.mjs");
    let config_value = Value::Dictionary(Dictionary::from_iter([
        ("Label", LABEL.into()),
        (
            "ProgramArguments",
            Value::Array(vec![path_value(&node)?, path_value(&script)?]),
        ),
        ("WorkingDirectory", path_value(&runtime)?),
        ("EnvironmentVariables", Value::Dictionary(env)),
        ("RunAtLoad", true.into()),
        ("KeepAlive", true.into()),
        ("StandardOutPath", path_value(&logs.join("bridge.log"))?),
        (
            "StandardErrorPath",
            path_value(&logs.join("bridge-error.log"))?,
        ),
    ]));
    let mut xml = Vec::new();
    config_value.to_writer_xml(&mut xml)?;
    if !fs::read(&config).is_ok_and(|old| old == xml) {
        // Replace the plist atomically. launchd retains the loaded definition
        // until bootout, so updated app bundles take effect immediately.
        let temp = agents.join(format!(".{LABEL}.{}.tmp", std::process::id()));
        fs::write(&temp, xml)?;
        if loaded {
            checked_launchctl(&["bootout", &service])?;
        }
        fs::rename(temp, &config)?;
    } else if loaded {
        return Ok(());
    }
    checked_launchctl(&["bootstrap", &domain, path_str(&config)?])?;
    Ok(())
}

fn path_str(path: &Path) -> io::Result<&str> {
    path.to_str()
        .ok_or_else(|| io::Error::other("LaunchAgent path must be valid UTF-8"))
}

fn path_value(path: &Path) -> io::Result<Value> {
    Ok(path_str(path)?.into())
}
