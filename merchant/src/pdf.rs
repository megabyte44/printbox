//! PDF page counting (blocking; call from `spawn_blocking`).

use std::path::Path;

pub fn page_count(path: &Path) -> Result<u32, String> {
    let doc = lopdf::Document::load(path).map_err(|e| format!("Cannot read PDF: {e}"))?;
    let n = doc.get_pages().len();
    u32::try_from(n).map_err(|_| "PDF has too many pages".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::{dictionary, Document, Object, Stream};

    fn make_pdf(pages: usize) -> Document {
        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let mut kids = Vec::new();
        for _ in 0..pages {
            let content = doc.add_object(Stream::new(dictionary! {}, Vec::new()));
            let page = doc.add_object(dictionary! {
                "Type" => "Page", "Parent" => pages_id, "Contents" => content,
                "MediaBox" => vec![0.into(), 0.into(), 200.into(), 200.into()],
            });
            kids.push(Object::Reference(page));
        }
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages", "Kids" => kids, "Count" => pages as i64,
            }),
        );
        let catalog = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
        doc.trailer.set("Root", catalog);
        doc
    }

    #[test]
    fn counts_pages() {
        let path = std::env::temp_dir().join(format!("pq-test-{}.pdf", std::process::id()));
        make_pdf(3).save(&path).unwrap();
        assert_eq!(page_count(&path), Ok(3));
        std::fs::remove_file(&path).unwrap();
    }

    #[test]
    fn bad_file_is_error() {
        assert!(page_count(Path::new("/definitely/not/here.pdf")).is_err());
    }
}
