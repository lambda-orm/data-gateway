package cli

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"regexp"

	"gopkg.in/yaml.v3"
)

// Profile is a gateway that dgw knows by a name: its URL and the names of the environment variables that have its
// credentials, never the credentials themselves.
type Profile struct {
	URL string `yaml:"url" json:"url"`
	// AdminURL is the URL of the transport management of the gateway (its sessions and its administration)
	AdminURL string `yaml:"adminUrl,omitempty" json:"adminUrl,omitempty"`
	// User is the user of dgw login (its password is asked, never kept)
	User string `yaml:"user,omitempty" json:"user,omitempty"`
	// APIKeyEnv is the variable of the environment that has the API key
	APIKeyEnv string `yaml:"apiKeyEnv,omitempty" json:"apiKeyEnv,omitempty"`
	// APIKeyHeader is the header of the API key, when the gateway doesn't use X-Api-Key
	APIKeyHeader string `yaml:"apiKeyHeader,omitempty" json:"apiKeyHeader,omitempty"`
	// TokenEnv is the variable of the environment that has the token (Bearer)
	TokenEnv string `yaml:"tokenEnv,omitempty" json:"tokenEnv,omitempty"`
	Stage    string `yaml:"stage,omitempty" json:"stage,omitempty"`
	// Timeout of each operation, as Go writes a duration (30s, 2m)
	Timeout string `yaml:"timeout,omitempty" json:"timeout,omitempty"`
	// Output is the format of the results: json, yaml, table, ndjson or raw
	Output string `yaml:"output,omitempty" json:"output,omitempty"`
}

// Config is the file of the profiles: $DGW_CONFIG, or config.yaml in the folder of configuration of the user
// (~/.config/dgw on Linux, ~/Library/Application Support/dgw on macOS, %AppData%\dgw on Windows).
type Config struct {
	Current  string              `yaml:"current,omitempty" json:"current,omitempty"`
	Profiles map[string]*Profile `yaml:"profiles,omitempty" json:"profiles,omitempty"`
	path     string
}

// configPath is where the file of the profiles is
func configPath(given string, getenv func(string) string) (string, error) {
	if given != "" {
		return given, nil
	}
	if env := getenv("DGW_CONFIG"); env != "" {
		return env, nil
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "dgw", "config.yaml"), nil
}

// loadConfig reads the file of the profiles; without one, none
func loadConfig(given string, getenv func(string) string) (*Config, error) {
	path, err := configPath(given, getenv)
	if err != nil {
		return nil, err
	}
	config := &Config{Profiles: map[string]*Profile{}, path: path}
	text, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return config, nil
	}
	if err != nil {
		return nil, err
	}
	if err := yaml.Unmarshal(text, config); err != nil {
		return nil, usageErrorf("%s: %v", path, err)
	}
	if config.Profiles == nil {
		config.Profiles = map[string]*Profile{}
	}
	return config, nil
}

// save writes the file of the profiles, readable only by its user
func (c *Config) save() error {
	if err := os.MkdirAll(filepath.Dir(c.path), 0o700); err != nil {
		return err
	}
	var buffer bytes.Buffer
	encoder := yaml.NewEncoder(&buffer)
	encoder.SetIndent(2)
	if err := encoder.Encode(c); err != nil {
		return err
	}
	if err := encoder.Close(); err != nil {
		return err
	}
	text := buffer.Bytes()
	header := "# The profiles of dgw: a URL and the names of the variables of the environment that have its credentials\n"
	return os.WriteFile(c.path, append([]byte(header), text...), 0o600)
}

var envName = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)

func checkEnvName(flag, name string) error {
	if name != "" && !envName.MatchString(name) {
		return usageErrorf("--%s is the name of a variable of the environment (GATEWAY_KEY), not its value", flag)
	}
	return nil
}

// profile is the profile of that name
func (c *Config) profile(name string) (*Profile, error) {
	p, ok := c.Profiles[name]
	if !ok {
		return nil, usageErrorf("no profile %q in %s (dgw profile list)", name, c.path)
	}
	return p, nil
}
