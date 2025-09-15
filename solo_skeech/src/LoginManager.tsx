import { createRepo, type RepoAsync, rememberUserLocal, forgetUserLocal, getRememberedName } from "./repoToggle";
import { IUser, IGame, newUser } from "./IUser";

export class LoginManager {
    loginDlg!: HTMLDivElement; // login dialog
    currentUser: IUser | null = null; // null when Guest
    repo: RepoAsync;

    constructor(user: IUser | null, repo: RepoAsync) {
        this.currentUser = user;
        this.repo = repo;
    }

    private async checkRememberedUser() {
        const remembered = getRememberedName();
            console.log('[Login] remembered?', !!remembered);
        if (remembered) {
            return await this.repo.getUserByName(remembered);            
        }
    }

    async initLoginFlow() : Promise<IUser | null> {
        console.log('[Login] init');
          // First check for remembered user
        const rememberedUser = await this.checkRememberedUser();
        if (rememberedUser) {
            this.currentUser = rememberedUser;
            return rememberedUser;
        }
        
        return new Promise<IUser | null>((resolve) => {
            // Login dialog
            this.loginDlg = document.createElement('div');
            this.loginDlg.style.cssText = 'position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.6);z-index:1000';
            this.loginDlg.innerHTML = `
  <form id="loginForm" style="color:#fff;background:#111;padding:18px 20px;border:1px solid #444;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.6);min-width:280px;max-width:90vw">
    <div style="font-weight:700;margin-bottom:8px;font-size:18px">Welcome to Skeech</div>
    <div style="opacity:.85;font-size:13px;line-height:1.3;margin-bottom:10px">
      Roll the ball to make <strong>21</strong>!<br/>
      But don’t go over, or your score resets to <strong>15</strong>.
    </div>
    <label style="display:block;margin-bottom:8px">Enter any name you want</label>
    <input id="uname" type="text" placeholder="Enter name" autofocus
           style="width:100%;padding:8px;border-radius:10px;background:#222;border:1px solid #444;color:#eee;outline:none"/>
    <label style="display:flex;gap:8px;align-items:center;margin-top:10px">
      <input id="remember" type="checkbox" checked/> <span>Remember me on this device</span>
    </label>
    <div id="guestWarn" style="display:none;color:#f6b26b;margin-top:8px;font-size:12px">Guest gameplay won't save stats.</div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
      <button type="submit" class="skeech-btn" style="width:auto">Continue</button>
    </div>
  </form>`;

            document.body.appendChild(this.loginDlg);
            
            const show = () => (this.loginDlg.style.display = 'flex');
            const hide = () => (this.loginDlg.style.display = 'none');

            const form = this.loginDlg.querySelector<HTMLFormElement>('#loginForm')!;
            const uname = this.loginDlg.querySelector<HTMLInputElement>('#uname')!;
            const remember = this.loginDlg.querySelector<HTMLInputElement>('#remember')!;
            const warn = this.loginDlg.querySelector<HTMLDivElement>('#guestWarn')!;

            const setCurrentUser = (u: IUser | null) => {
                console.log('[Login] useUser', u ? u.userName : 'Guest');
                this.currentUser = u; // null means Guest
                hide();
                resolve(this.currentUser);
                return this.currentUser;
            };

            

            show();
            uname.addEventListener('input', () => {
                warn.style.display = (uname.value.trim().toLowerCase() === 'guest') ? 'block' : 'none';
            });

            form.onsubmit = async (e) => {
                console.log('[Login] submit');
                e.preventDefault();
                
                const name = uname.value.trim();
                if (!name) return;
                if (name.toLowerCase() === 'guest') { return setCurrentUser(null); }
                
                let user = await this.repo.getUserByName(name);
                if (!user) { user = await this.repo.upsertUser(newUser(name)); }
                if (remember.checked) rememberUserLocal(user.id, user.userName);
                return setCurrentUser(user);
            };

        });

        
    }

}
