//! Server-sent-event decoding.
//!
//! Chunks from the network split events at arbitrary byte offsets, so the decoder
//! buffers until it sees a blank line and only then yields the `data` payload.
//! Comment lines (`: keep-alive`) and `event:` names are ignored; providers put
//! the type inside the JSON payload instead.

#[derive(Default)]
pub struct SseBuffer {
    pending: String,
}

impl SseBuffer {
    /// Feed a raw chunk; returns every complete `data` payload it completed.
    pub fn push(&mut self, chunk: &str) -> Vec<String> {
        self.pending.push_str(&chunk.replace("\r\n", "\n"));
        let mut payloads = Vec::new();

        while let Some(index) = self.pending.find("\n\n") {
            let block: String = self.pending.drain(..index + 2).collect();
            if let Some(payload) = extract_data(&block) {
                payloads.push(payload);
            }
        }

        payloads
    }
}

fn extract_data(block: &str) -> Option<String> {
    let mut lines: Vec<&str> = Vec::new();
    for line in block.lines() {
        let line = line.trim_end();
        if let Some(rest) = line.strip_prefix("data:") {
            lines.push(rest.strip_prefix(' ').unwrap_or(rest));
        }
    }
    if lines.is_empty() {
        None
    } else {
        Some(lines.join("\n"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reassembles_events_split_across_chunks() {
        let mut buffer = SseBuffer::default();
        assert!(buffer.push("data: {\"a\":").is_empty());
        assert_eq!(buffer.push("1}\n\n"), vec!["{\"a\":1}".to_string()]);
    }

    #[test]
    fn yields_each_event_and_ignores_comments() {
        let mut buffer = SseBuffer::default();
        let events = buffer.push(": ping\n\nevent: delta\ndata: one\n\ndata: two\n\n");
        assert_eq!(events, vec!["one".to_string(), "two".to_string()]);
    }

    #[test]
    fn handles_crlf_and_multiline_data() {
        let mut buffer = SseBuffer::default();
        let events = buffer.push("data: first\r\ndata: second\r\n\r\n");
        assert_eq!(events, vec!["first\nsecond".to_string()]);
    }

    #[test]
    fn keeps_incomplete_tail_until_next_chunk() {
        let mut buffer = SseBuffer::default();
        assert!(buffer.push("data: half").is_empty());
        assert_eq!(buffer.push("\n\n"), vec!["half".to_string()]);
    }
}
