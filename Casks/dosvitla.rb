cask "dosvitla" do
  arch arm: "arm64", intel: "x64"

  version "0.3.4"
  sha256 :no_check

  url "https://github.com/suiarko/dosvitla/releases/download/v#{version}/DoSvitla-#{version}-mac-#{arch}.dmg"
  name "ДоСвітла (DoSvitla)"
  desc "Minimalist desktop widget for tracking DTEK power outage schedules"
  homepage "https://github.com/suiarko/dosvitla"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "DoSvitla.app"

  zap trash: [
    "~/Library/Application Support/dosvitla",
    "~/Library/Preferences/com.dosvitla.widget.plist",
  ]
end
