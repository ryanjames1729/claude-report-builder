/** The footer under every screen of the app. It is not part of the report, so it never prints or exports. */
export function SiteFooter({ year = new Date().getFullYear() }: { year?: number }) {
  return (
    <footer className="site-foot" data-testid="site-footer">
      <div className="site-foot-inner">
        <p>© {year} Carolina Day School · Technology Office</p>
        <p className="site-foot-credit">Built by Pixel and Pines Labs</p>
      </div>
    </footer>
  );
}
