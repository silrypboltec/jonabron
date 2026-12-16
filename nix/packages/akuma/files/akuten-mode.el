;;; akuten-mode.el --- Major mode for .AKUTEN files  -*- lexical-binding: t; -*-

;;; Commentary:
;; Highlights the AKUTEN rules (";;" comments, "#" headings, lists, tasks,
;; @tags, links, fenced code), follows links and shows inline images.

;;; Code:

(require 'subr-x)
(require 'seq)

(defgroup akuten nil "AKUTEN documents." :group 'text)

(defcustom akuten-auto-show-images t
  "Show inline images when entering `akuten-mode' and after saving."
  :type 'boolean)

(defcustom akuten-confirm-functions t
  "Ask before running each function when rendering.
Functions run arbitrary commands from the file, so only set this to nil
for files you trust."
  :type 'boolean)

(defface akuten-code-face '((t :inherit font-lock-constant-face))
  "Face for fenced code blocks.")

(defconst akuten-image-regexp "!\\[\\([^]\n]*\\)\\](\\([^)\n]+\\))")
(defconst akuten-link-regexp "\\[\\([^]\n]+\\)\\](\\([^)\n]+\\))")
(defconst akuten-url-regexp "https?://[^] \t\n<>()\"]+")

(defvar akuten-font-lock-keywords
  `(("^```.*\n\\(?:.*\n\\)*?```$" 0 'akuten-code-face t)
    (";;.*$" . font-lock-comment-face)
    ("^#\\{1,6\\} .*$" . font-lock-function-name-face)
    ("^[ ]*\\(- \\[[xX]\\]\\)" 1 font-lock-string-face)
    ("^[ ]*\\(- \\[ \\]\\)" 1 font-lock-warning-face)
    ("^[ ]*\\(-\\) " 1 font-lock-keyword-face)
    (,(concat "!?" akuten-link-regexp) 0 '(face link mouse-face highlight))
    (,akuten-url-regexp 0 '(face link mouse-face highlight))
    ("!:=[^\n]*?=:!" 0 'font-lock-variable-name-face)
    ("!:\\.[^\n]*?\\.:!" 0 'font-lock-type-face)
    ("@[[:alnum:]_-]+" . font-lock-type-face)))

(defun akuten--in-code-p (pos)
  "Non-nil if POS is inside a fenced code block."
  (save-excursion
    (goto-char pos)
    (let ((end (line-beginning-position)) (n 0))
      (goto-char (point-min))
      (while (re-search-forward "^```" end t) (setq n (1+ n)))
      (= 1 (% n 2)))))

(defun akuten--resolve (target)
  "Return local file for TARGET, or nil if it is a remote URL."
  (unless (string-match-p "\\`[a-z]+://\\|\\`mailto:" target)
    (expand-file-name (string-remove-prefix "file://" target)
                      (if buffer-file-name (file-name-directory buffer-file-name)
                        default-directory))))

(defun akuten--target-at-point ()
  "Return the link target on the current line at point, or nil."
  (let ((pt (point)) found)
    (save-excursion
      (dolist (re (list akuten-link-regexp akuten-url-regexp))
        (goto-char (line-beginning-position))
        (while (and (not found) (re-search-forward re (line-end-position) t))
          (when (and (<= (match-beginning 0) pt) (<= pt (match-end 0)))
            (setq found (if (eq re akuten-link-regexp) (match-string 2) (match-string 0)))))))
    found))

(defun akuten-open-link ()
  "Open the link at point: URLs in the browser, paths in Emacs."
  (interactive)
  (let ((target (akuten--target-at-point)))
    (cond ((null target) (user-error "No link at point"))
          ((akuten--resolve target) (find-file (akuten--resolve target)))
          (t (browse-url target)))))

(defun akuten-open-link-mouse (event)
  "Open the link under mouse EVENT."
  (interactive "e")
  (mouse-set-point event)
  (akuten-open-link))

(defvar-local akuten--image-overlays nil)

(defun akuten-hide-images ()
  "Remove inline images."
  (interactive)
  (mapc #'delete-overlay akuten--image-overlays)
  (setq akuten--image-overlays nil))

(defun akuten-show-images ()
  "Show local images from ![alt](path) under their lines."
  (interactive)
  (akuten-hide-images)
  (when (display-graphic-p)
    (let ((width (floor (* 0.8 (window-body-width (get-buffer-window) t)))))
      (save-excursion
        (goto-char (point-min))
        (while (re-search-forward akuten-image-regexp nil t)
          (let ((file (akuten--resolve (match-string 2)))
                (beg (match-beginning 0)) (end (match-end 0)))
            (when (and file (file-readable-p file) (not (akuten--in-code-p beg)))
              (let ((img (ignore-errors (create-image file nil nil :max-width width)))
                    (ov (make-overlay end end)))
                (when img
                  (overlay-put ov 'after-string
                               (concat "\n" (propertize " " 'display img)))
                  (push ov akuten--image-overlays))))))))))

(defun akuten-toggle-images ()
  "Show inline images, or hide them if shown."
  (interactive)
  (if akuten--image-overlays (akuten-hide-images) (akuten-show-images)))

;;; Variables, arrays and functions

(defconst akuten--token-regexp
  (let ((n "[A-Za-z_][A-Za-z0-9_.]*"))
    (concat "\\(`[^`\n]+`\\)"                          ; 1 code span
            "\\|!:=\\(" n "\\)=:!"                     ; 2 reference
            "\\|!:=\\(" n "\\)=\\([^\n]*?\\)=:!"       ; 3 name, 4 value
            "\\|!:\\.\\(" n "\\)=\\([^\n]*?\\)\\.:!")) ; 5 name, 6 items
  "One match per token on a line.")

(defconst akuten--fn-open-regexp
  "^!:<[ \t]*\\([A-Za-z_][A-Za-z0-9_.]*\\):\\([A-Za-z0-9_+.-]+\\)[ \t]*$")
(defconst akuten--fn-close-regexp "^[ \t]*>:![ \t]*$")

(defun akuten--scan ()
  "Return the items of the buffer, in order.
Each is (def S E NAME VALUE), (ref S E NAME), (arr S E NAME LIST) or
(fn S E NAME LANG BODY).  Comments, fenced code and function bodies are skipped."
  (let (items fence)
    (save-excursion
      (goto-char (point-min))
      (while (not (eobp))
        (let ((bol (point)) (eol (line-end-position)))
          (cond
           ((looking-at "```") (setq fence (not fence)))
           (fence nil)
           ((looking-at "[ \t]*;;") nil)
           ((looking-at akuten--fn-open-regexp)
            (let ((name (match-string-no-properties 1))
                  (lang (match-string-no-properties 2))
                  (body-start (1+ eol)))
              (goto-char eol)
              (when (re-search-forward akuten--fn-close-regexp nil t)
                (push (list 'fn bol (match-end 0) name lang
                            (buffer-substring-no-properties
                             (min body-start (match-beginning 0)) (match-beginning 0)))
                      items))))
           (t
            (while (re-search-forward akuten--token-regexp eol t)
              (let ((s (match-beginning 0)) (e (match-end 0)))
                (cond ((match-string 2) (push (list 'ref s e (match-string-no-properties 2)) items))
                      ((match-string 3) (push (list 'def s e (match-string-no-properties 3)
                                                    (match-string-no-properties 4))
                                              items))
                      ((match-string 5) (push (list 'arr s e (match-string-no-properties 5)
                                                    (split-string (match-string-no-properties 6)
                                                                  "[ \t]*,[ \t]*" t "[ \t]+"))
                                              items))))))))
        (forward-line 1)))
    (nreverse items)))

(defun akuten--sq (s)
  (concat "'" (replace-regexp-in-string "'" "'\\''" s t t) "'"))

(defun akuten--call (fn vars arrays)
  "Run function item FN; return its output, or \"Error\"."
  (let* ((lang (nth 4 fn))
         (cmd (cond ((member lang '("sh" "bash")) "bash")
                    ((member lang '("python" "py")) "python3")
                    (t lang)))
         (arrays (seq-filter (lambda (a) (listp (cdr a))) arrays))
         (process-environment
          (append (mapcar (lambda (v) (format "%s=%s" (car v) (cdr v))) vars)
                  (mapcar (lambda (a) (format "%s=%s" (car a) (string-join (cdr a) "\n"))) arrays)
                  process-environment))
         (prelude (if (equal cmd "bash")
                      (mapconcat (lambda (a)
                                   (format "%s=(%s)\n" (car a)
                                           (mapconcat #'akuten--sq (cdr a) " ")))
                                 arrays "")
                    "")))
    (condition-case nil
        (with-temp-buffer
          (insert prelude (nth 5 fn))
          (let ((status (if (executable-find "timeout")
                            (call-process-region (point-min) (point-max) "timeout"
                                                 t '(t nil) nil "10" cmd "-")
                          (call-process-region (point-min) (point-max) cmd
                                               t '(t nil) nil "-"))))
            (if (eq status 0) (string-trim-right (buffer-string)) "Error")))
      (error "Error"))))

(defun akuten--resolver (items)
  "Return a function mapping a name to the text it stands for."
  (let (vars arrays fns (cache (make-hash-table :test 'equal)))
    (dolist (it items)
      (pcase (car it)
        ('def (setf (alist-get (nth 3 it) vars nil nil #'equal) (nth 4 it)))
        ('fn (setf (alist-get (nth 3 it) fns nil nil #'equal) it))))
    (dolist (it items)
      (when (eq (car it) 'arr)
        (let ((vals (mapcar (lambda (n) (if-let ((v (assoc n vars))) (cdr v) :error))
                            (nth 4 it))))
          (setf (alist-get (nth 3 it) arrays nil nil #'equal)
                (if (memq :error vals) :error vals)))))
    (lambda (name)
      (cond
       ((assoc name vars) (cdr (assoc name vars)))
       ((assoc name arrays)
        (let ((a (cdr (assoc name arrays))))
          (if (eq a :error) "Error" (string-join a ", "))))
       ((assoc name fns)
        (or (gethash name cache)
            (puthash name
                     (let ((fn (cdr (assoc name fns))))
                       (if (and akuten-confirm-functions
                                (not (yes-or-no-p
                                      (format "Run function %s (%s) from this file? It can run any command. "
                                              name (nth 4 fn)))))
                           "⟨not run⟩"
                         (akuten--call fn vars arrays)))
                     cache)))
       (t "Error")))))

(defvar-local akuten--render-overlays nil)

(defun akuten-unrender ()
  "Show the source again."
  (interactive)
  (mapc #'delete-overlay akuten--render-overlays)
  (setq akuten--render-overlays nil))

(defun akuten--show (s e text)
  (let ((ov (make-overlay s e)))
    (overlay-put ov 'display
                 (propertize text 'face (if (equal text "Error") 'error 'font-lock-variable-name-face)))
    (push ov akuten--render-overlays)))

(defun akuten--whole-line-p (s e)
  "Non-nil if S..E is all there is on its line."
  (save-excursion (goto-char s) (and (bolp) (progn (goto-char e) (eolp)))))

(defun akuten-render ()
  "Show variable values, array results and function output in place of the syntax."
  (interactive)
  (akuten-unrender)
  (let* ((items (akuten--scan))
         (value (akuten--resolver items)))
    (dolist (it items)
      (let ((s (nth 1 it)) (e (nth 2 it)))
        (pcase (car it)
          ('def (akuten--show s e (nth 4 it)))
          ('ref (akuten--show s e (funcall value (nth 3 it))))
          ('arr (akuten--show s (if (akuten--whole-line-p s e) (min (point-max) (1+ e)) e) ""))
          ('fn (akuten--show s (min (point-max) (1+ e)) "")))))))

(defun akuten-toggle-render ()
  "Render variables and functions, or show the source if rendered."
  (interactive)
  (if akuten--render-overlays (akuten-unrender) (akuten-render)))

(defvar akuten-mode-map
  (let ((m (make-sparse-keymap)))
    (define-key m (kbd "C-c C-o") #'akuten-open-link)
    (define-key m (kbd "C-c C-i") #'akuten-toggle-images)
    (define-key m (kbd "C-c C-r") #'akuten-toggle-render)
    (define-key m [mouse-2] #'akuten-open-link-mouse)
    m))

;;;###autoload
(define-derived-mode akuten-mode text-mode "AKUTEN"
  "Major mode for editing .AKUTEN documents."
  (setq-local comment-start ";; ")
  (setq-local font-lock-multiline t)
  (setq-local font-lock-defaults '(akuten-font-lock-keywords))
  (when akuten-auto-show-images
    (add-hook 'after-save-hook #'akuten-show-images nil t)
    (when buffer-file-name (akuten-show-images))))

;;;###autoload
(add-to-list 'auto-mode-alist '("\\.[aA][kK][uU][tT][eE][nN]\\'" . akuten-mode))

(provide 'akuten-mode)
;;; akuten-mode.el ends here
