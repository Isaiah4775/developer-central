//! Cancellation registry for in-flight AI streams.
//!
//! Tauri hands each request an id; the UI can stop it by id. The flag is checked
//! between network chunks, so stopping is immediate and never blocks the runtime.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

fn registry() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    static REGISTRY: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();
    REGISTRY.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Register a fresh, un-cancelled token for this request id.
pub fn begin(request_id: &str) -> Arc<AtomicBool> {
    let token = Arc::new(AtomicBool::new(false));
    if let Ok(mut guard) = registry().lock() {
        guard.insert(request_id.to_string(), token.clone());
    }
    token
}

pub fn cancel(request_id: &str) {
    if let Ok(guard) = registry().lock() {
        if let Some(token) = guard.get(request_id) {
            token.store(true, Ordering::Relaxed);
        }
    }
}

/// Drop the entry once the stream has finished, so ids do not accumulate.
pub fn finish(request_id: &str) {
    if let Ok(mut guard) = registry().lock() {
        guard.remove(request_id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancel_only_affects_its_own_request() {
        let first = begin("first");
        let second = begin("second");
        cancel("first");
        assert!(first.load(Ordering::Relaxed));
        assert!(!second.load(Ordering::Relaxed));
        finish("first");
        finish("second");
    }

    #[test]
    fn cancelled_ids_are_forgotten() {
        let token = begin("done");
        cancel("done");
        finish("done");
        assert!(token.load(Ordering::Relaxed));
        // A new request reuses the id without inheriting the old flag.
        let fresh = begin("done");
        assert!(!fresh.load(Ordering::Relaxed));
        finish("done");
    }
}
