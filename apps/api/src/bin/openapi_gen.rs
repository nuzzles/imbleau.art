use art_api::ApiDoc;
use utoipa::OpenApi;

fn main() -> serde_json::Result<()> {
    serde_json::to_writer(std::io::stdout().lock(), &ApiDoc::openapi())
}
