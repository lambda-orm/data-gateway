//! What the tests that start a gateway share.

use std::net::{TcpListener, TcpStream};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU16, Ordering};

/// The ports of a run of the tests: below the ones the system gives to a connection or to a bind of port 0, which could
/// take one before the gateway does. The first is held while the run lasts, so that another run takes other ports.
const PORTS: u16 = 200;

/// A port for a gateway, never the same twice.
pub fn free_port() -> u16 {
    static HELD: OnceLock<(TcpListener, u16)> = OnceLock::new();
    static NEXT: AtomicU16 = AtomicU16::new(1);
    let (_, first) = HELD.get_or_init(|| {
        (20_000..32_000)
            .step_by(usize::from(PORTS))
            .find_map(|port| Some((TcpListener::bind(("127.0.0.1", port)).ok()?, port)))
            .expect("free ports")
    });
    loop {
        let next = NEXT.fetch_add(1, Ordering::Relaxed);
        assert!(next < PORTS, "no more ports for this run");
        if TcpListener::bind(("127.0.0.1", first + next)).is_ok() {
            return first + next;
        }
    }
}

/// Whether every one of these ports answers: each transport opens its own
pub fn all_open(ports: &[u16]) -> bool {
    ports
        .iter()
        .all(|port| TcpStream::connect(("127.0.0.1", *port)).is_ok())
}
