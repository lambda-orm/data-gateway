package cli

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	gateway "github.com/lambda-orm/data-gateway/packages/client-go"
	"github.com/lambda-orm/data-gateway/packages/client-go/admin"
	"github.com/spf13/cobra"
	"gopkg.in/yaml.v3"
)

// The sessions of management (docs/CLI.md §2.1): `dgw login` opens one with a credential and keeps only its token, in
// sessions.yaml next to the profiles, by the URL of management. The session is the gateway's: it keeps it in its state,
// lists it in the IDE and can revoke it.

// storedSession is a session dgw keeps: its token is secret, the file is readable only by its user
type storedSession struct {
	Token      string `yaml:"token"`
	Credential string `yaml:"credential,omitempty"`
	ID         string `yaml:"id,omitempty"`
	ExpiresAt  string `yaml:"expiresAt,omitempty"`
}

type sessionFile struct {
	Sessions map[string]*storedSession `yaml:"sessions,omitempty"`
	path     string
}

func sessionsPath(configFile string, getenv func(string) string) (string, error) {
	if env := getenv("DGW_SESSIONS"); env != "" {
		return env, nil
	}
	config, err := configPath(configFile, getenv)
	if err != nil {
		return "", err
	}
	return filepath.Join(filepath.Dir(config), "sessions.yaml"), nil
}

func loadSessions(configFile string, getenv func(string) string) (*sessionFile, error) {
	path, err := sessionsPath(configFile, getenv)
	if err != nil {
		return nil, err
	}
	file := &sessionFile{Sessions: map[string]*storedSession{}, path: path}
	text, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return file, nil
	}
	if err != nil {
		return nil, err
	}
	if err := yaml.Unmarshal(text, file); err != nil {
		return nil, usageErrorf("%s: %v", path, err)
	}
	if file.Sessions == nil {
		file.Sessions = map[string]*storedSession{}
	}
	return file, nil
}

func (f *sessionFile) save() error {
	if err := os.MkdirAll(filepath.Dir(f.path), 0o700); err != nil {
		return err
	}
	var buffer bytes.Buffer
	buffer.WriteString("# The sessions of dgw (dgw login): their tokens are secret; dgw logout closes them\n")
	encoder := yaml.NewEncoder(&buffer)
	encoder.SetIndent(2)
	if err := encoder.Encode(f); err != nil {
		return err
	}
	if err := encoder.Close(); err != nil {
		return err
	}
	return os.WriteFile(f.path, buffer.Bytes(), 0o600)
}

// adminTarget is what the flags, the profile and the environment say of management
type adminTarget struct {
	url          string
	profile      string
	user         string
	apiKey       string
	apiKeyHeader string
	token        string
	session      string
	options      []admin.Option
	output       string
}

// resolveAdmin says how to reach management: --admin-url, the profile, DATA_GATEWAY_ADMIN_URL (in the order of
// resolve), and the credentials of the profile or the environment for a login
func (a *app) resolveAdmin() (*adminTarget, error) {
	config, err := loadConfig(a.configFile, a.getenv)
	if err != nil {
		return nil, err
	}
	name, chosen := a.profile, true
	if name == "" {
		name = a.getenv("DGW_PROFILE")
	}
	if name == "" {
		name, chosen = config.Current, false
	}
	profile := &Profile{}
	if name != "" {
		if profile, err = config.profile(name); err != nil {
			return nil, err
		}
	}
	pick := func(flag, fromProfile, fromEnv string) string {
		order := []string{flag, fromEnv, fromProfile}
		if chosen {
			order = []string{flag, fromProfile, fromEnv}
		}
		for _, v := range order {
			if v != "" {
				return v
			}
		}
		return ""
	}
	envOf := func(variable string) string {
		if variable == "" {
			return ""
		}
		return a.getenv(variable)
	}
	t := &adminTarget{
		url:          strings.TrimRight(pick(a.adminURL, profile.AdminURL, a.getenv("DATA_GATEWAY_ADMIN_URL")), "/"),
		profile:      name,
		user:         profile.User,
		apiKey:       pick(a.apiKey, envOf(profile.APIKeyEnv), a.getenv("DATA_GATEWAY_API_KEY")),
		apiKeyHeader: pick(a.apiKeyHeader, profile.APIKeyHeader, ""),
		token:        pick(a.token, envOf(profile.TokenEnv), a.getenv("DATA_GATEWAY_TOKEN")),
		session:      pick(a.session, "", a.getenv("DATA_GATEWAY_SESSION")),
		output:       pick(a.output, profile.Output, a.getenv("DGW_OUTPUT")),
	}
	if t.url == "" {
		return nil, usageErrorf("no management: --admin-url, DATA_GATEWAY_ADMIN_URL or a profile (dgw profile set <name> --admin-url …)")
	}
	timeout := a.timeout
	if timeout == 0 && profile.Timeout != "" {
		if timeout, err = time.ParseDuration(profile.Timeout); err != nil {
			return nil, usageErrorf("the timeout of the profile %s: %v", name, err)
		}
	}
	if timeout > 0 {
		t.options = append(t.options, admin.WithTimeout(timeout))
	}
	extra, err := headers(a.headers)
	if err != nil {
		return nil, err
	}
	for k, v := range extra {
		t.options = append(t.options, admin.WithHeader(k, v))
	}
	return t, nil
}

func (t *adminTarget) client(options ...admin.Option) (*admin.Client, error) {
	c, err := admin.New(t.url, append(append([]admin.Option{}, t.options...), options...)...)
	if err != nil {
		return nil, usageErrorf("%v", err)
	}
	return c, nil
}

// credentialOf is the credential of a login without a password: the API key or the token of the flags, the profile
// or the environment
func (t *adminTarget) credential() (admin.Credential, bool) {
	switch {
	case t.apiKey != "":
		return admin.APIKey(t.apiKey, t.apiKeyHeader), true
	case t.token != "":
		return admin.Bearer(t.token), true
	}
	return admin.Credential{}, false
}

func clientInfo() admin.ClientInfo {
	return admin.ClientInfo{App: "dgw", Version: version(), Kind: "cli"}
}

// adminSession is a client of management with a session: --session or DATA_GATEWAY_SESSION, else the one of dgw login,
// else (in a pipeline) one opened with the API key or the token for this run and closed at its end (done)
func (a *app) adminSession(ctx context.Context) (client *admin.Client, p *printer, done func(), err error) {
	t, err := a.resolveAdmin()
	if err != nil {
		return nil, nil, nil, err
	}
	if p, err = a.printer(t.output); err != nil {
		return nil, nil, nil, err
	}
	nothing := func() {}
	if t.session != "" {
		client, err = t.client(admin.WithSession(t.session))
		return client, p, nothing, err
	}
	sessions, err := loadSessions(a.configFile, a.getenv)
	if err != nil {
		return nil, nil, nil, err
	}
	if stored := sessions.Sessions[t.url]; stored != nil && stored.Token != "" {
		client, err = t.client(admin.WithSession(stored.Token))
		return client, p, nothing, err
	}
	credential, ok := t.credential()
	if !ok {
		return nil, nil, nil, usageErrorf("no session in %s: dgw login (or DATA_GATEWAY_SESSION, DATA_GATEWAY_API_KEY, DATA_GATEWAY_TOKEN)", t.url)
	}
	if client, err = t.client(); err != nil {
		return nil, nil, nil, err
	}
	if _, err = client.Login(ctx, credential, clientInfo()); err != nil {
		return nil, nil, nil, err
	}
	return client, p, func() { _ = client.Logout(context.WithoutCancel(ctx)) }, nil
}

// runAdmin is a command of management: with a session, its operation and its result printed
func (a *app) runAdmin(do func(ctx context.Context, c *admin.Client) (any, error)) func(*cobra.Command, []string) error {
	return func(cmd *cobra.Command, _ []string) error {
		client, p, done, err := a.adminSession(cmd.Context())
		if err != nil {
			return err
		}
		defer done()
		result, err := do(cmd.Context(), client)
		if err != nil {
			a.forgetEndedSession(err)
			return err
		}
		if result == nil {
			return nil
		}
		return p.printValue(result)
	}
}

// forgetEndedSession: a session the gateway says ended (expired, revoked) is removed from sessions.yaml
func (a *app) forgetEndedSession(err error) {
	var gw *gateway.Error
	if !errors.As(err, &gw) || gw.Status != 401 || !strings.HasPrefix(gw.Name, "Session") {
		return
	}
	t, terr := a.resolveAdmin()
	if terr != nil || t.session != "" {
		return
	}
	if sessions, serr := loadSessions(a.configFile, a.getenv); serr == nil && sessions.Sessions[t.url] != nil {
		delete(sessions.Sessions, t.url)
		_ = sessions.save()
	}
}

// readPassword reads a password from the terminal without showing it (stty on Unix), or a line of stdin
func (a *app) readPassword(prompt string, fromStdin bool) (string, error) {
	file, isFile := a.in.stdin.(*os.File)
	terminal := false
	if isFile {
		if info, err := file.Stat(); err == nil {
			terminal = info.Mode()&os.ModeCharDevice != 0
		}
	}
	if !fromStdin && !terminal {
		return "", usageErrorf("no terminal to ask the password: --password-stdin (echo \"$PASSWORD\" | dgw login --user … --password-stdin)")
	}
	if terminal && !fromStdin {
		_, _ = io.WriteString(a.stderr, prompt)
		if runtime.GOOS != "windows" {
			if off := exec.Command("stty", "-echo"); off != nil {
				off.Stdin = file
				if off.Run() == nil {
					defer func() {
						on := exec.Command("stty", "echo")
						on.Stdin = file
						_ = on.Run()
						_, _ = io.WriteString(a.stderr, "\n")
					}()
				}
			}
		}
	}
	if a.in.consumed {
		return "", usageErrorf("stdin (-) can be read only once")
	}
	a.in.consumed = true
	line, err := bufio.NewReader(a.in.stdin).ReadString('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		return "", err
	}
	password := strings.TrimRight(line, "\r\n")
	if password == "" {
		return "", usageErrorf("an empty password")
	}
	return password, nil
}

func (a *app) loginCommand() *cobra.Command {
	var user, apiKeyEnv, tokenEnv string
	var passwordStdin bool
	cmd := &cobra.Command{
		Use:   "login",
		Short: "Open a session in management (the administration): only its token is kept",
		Long: `Opens a session in the transport management of the gateway (--admin-url, DATA_GATEWAY_ADMIN_URL or the profile)
and keeps its token in sessions.yaml, next to the profiles (only its user can read it); never the credential.

The credential, from the first given: --user (its password asked without showing it, or --password-stdin),
--api-key-env, --token-env; else the API key or the token of the profile or the environment; else the user of the
profile. The session expires (sessions.idleTimeout, maxLifetime of the gateway): then dgw login again.`,
		Example: `  dgw login --user modeler
  echo "$MODELER_PASSWORD" | dgw login --user modeler --password-stdin
  dgw login --api-key-env NORTHWIND_ADMIN_KEY
  dgw -p prod login`,
		Args: cobra.NoArgs,
	}
	cmd.Flags().StringVar(&user, "user", "", "the user (its password is asked)")
	cmd.Flags().BoolVar(&passwordStdin, "password-stdin", false, "read the password from stdin")
	cmd.Flags().StringVar(&apiKeyEnv, "api-key-env", "", "the variable of the environment that has the API key")
	cmd.Flags().StringVar(&tokenEnv, "token-env", "", "the variable of the environment that has the token (a JWT)")
	cmd.RunE = func(cmd *cobra.Command, _ []string) error {
		for flag, name := range map[string]string{"api-key-env": apiKeyEnv, "token-env": tokenEnv} {
			if err := checkEnvName(flag, name); err != nil {
				return err
			}
		}
		t, err := a.resolveAdmin()
		if err != nil {
			return err
		}
		valueOf := func(flag, variable string) (string, error) {
			value := a.getenv(variable)
			if value == "" {
				return "", usageErrorf("--%s: the variable %s is empty", flag, variable)
			}
			return value, nil
		}
		var credential admin.Credential
		switch {
		case user != "":
			password, err := a.readPassword("Password of "+user+": ", passwordStdin)
			if err != nil {
				return err
			}
			credential = admin.Basic(user, password)
		case apiKeyEnv != "":
			key, err := valueOf("api-key-env", apiKeyEnv)
			if err != nil {
				return err
			}
			credential = admin.APIKey(key, t.apiKeyHeader)
		case tokenEnv != "":
			token, err := valueOf("token-env", tokenEnv)
			if err != nil {
				return err
			}
			credential = admin.Bearer(token)
		default:
			var ok bool
			if credential, ok = t.credential(); !ok {
				if t.user == "" {
					return usageErrorf("whose session: --user, --api-key-env, --token-env, or a profile with them")
				}
				password, err := a.readPassword("Password of "+t.user+": ", passwordStdin)
				if err != nil {
					return err
				}
				credential = admin.Basic(t.user, password)
			}
		}
		client, err := t.client()
		if err != nil {
			return err
		}
		login, err := client.Login(cmd.Context(), credential, clientInfo())
		if err != nil {
			return err
		}
		sessions, err := loadSessions(a.configFile, a.getenv)
		if err != nil {
			return err
		}
		sessions.Sessions[t.url] = &storedSession{Token: login.Token, Credential: login.Credential, ID: login.ID, ExpiresAt: login.ExpiresAt}
		if err := sessions.save(); err != nil {
			return err
		}
		a.warn(fmt.Sprintf("logged in to %s as %s (session %s, until %s)", t.url, login.Credential, login.ID, login.ExpiresAt))
		return nil
	}
	return cmd
}

func (a *app) logoutCommand() *cobra.Command {
	var all bool
	cmd := &cobra.Command{
		Use:   "logout",
		Short: "Close the session of management (in the gateway) and forget its token",
		Args:  cobra.NoArgs,
	}
	cmd.Flags().BoolVar(&all, "all", false, "close every session of the credential, in any machine")
	cmd.RunE = func(cmd *cobra.Command, _ []string) error {
		t, err := a.resolveAdmin()
		if err != nil {
			return err
		}
		sessions, err := loadSessions(a.configFile, a.getenv)
		if err != nil {
			return err
		}
		token, credential := t.session, ""
		if stored := sessions.Sessions[t.url]; token == "" && stored != nil {
			token, credential = stored.Token, stored.Credential
		}
		if token == "" {
			return usageErrorf("no session in %s", t.url)
		}
		client, err := t.client(admin.WithSession(token))
		if err != nil {
			return err
		}
		if all {
			if credential == "" {
				var current struct {
					Credential string `json:"credential"`
				}
				if err := client.Do(cmd.Context(), "GET", "/sessions/current", nil, &current); err != nil {
					return err
				}
				credential = current.Credential
			}
			_, err = client.RevokeCredential(cmd.Context(), credential, false)
		} else {
			err = client.Logout(cmd.Context())
		}
		var gw *gateway.Error
		ended := errors.As(err, &gw) && gw.Status == 401
		if err != nil && !ended {
			return err
		}
		if sessions.Sessions[t.url] != nil && sessions.Sessions[t.url].Token == token {
			delete(sessions.Sessions, t.url)
			if err := sessions.save(); err != nil {
				return err
			}
		}
		if ended {
			a.warn("the session had already ended: " + gw.Message)
		} else {
			a.warn("logged out of " + t.url)
		}
		return nil
	}
	return cmd
}

func (a *app) sessionCommand() *cobra.Command {
	cmd := &cobra.Command{
		Use:   "session",
		Short: "The sessions of management: this one, the ones of the credential, or every one (session.admin)",
		Example: `  dgw session current
  dgw session list --all -o table
  dgw session revoke 7f3c…`,
	}
	current := &cobra.Command{Use: "current", Short: "This session as the gateway lists it", Args: cobra.NoArgs}
	current.RunE = a.runAdmin(func(ctx context.Context, c *admin.Client) (any, error) { return c.Current(ctx) })
	var all bool
	list := &cobra.Command{Use: "list", Short: "The sessions of the credential; --all, every credential's (session.admin)", Args: cobra.NoArgs}
	list.Flags().BoolVar(&all, "all", false, "every credential's (the action session.admin)")
	list.RunE = a.runAdmin(func(ctx context.Context, c *admin.Client) (any, error) { return c.Sessions(ctx, all) })
	revoke := &cobra.Command{Use: "revoke <id>…", Short: "End sessions by their id (of the credential, or any with session.admin)", Args: cobra.MinimumNArgs(1)}
	revoke.RunE = func(cmd *cobra.Command, args []string) error {
		return a.runAdmin(func(ctx context.Context, c *admin.Client) (any, error) {
			for _, id := range args {
				if err := c.Revoke(ctx, id); err != nil {
					return nil, err
				}
			}
			return nil, nil
		})(cmd, args)
	}
	cmd.AddCommand(current, list, revoke)
	return cmd
}
