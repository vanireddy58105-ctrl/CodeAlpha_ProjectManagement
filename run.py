import subprocess
import sys
import os

def run():
    print("====================================================")
    print("    Collaborative Board Application Launcher        ")
    print("====================================================")
    
    base_dir = os.path.dirname(os.path.abspath(__file__))
    venv_dir = os.path.join(base_dir, "venv")
    
    # Detect platform-specific venv paths
    if os.name == "nt":  # Windows
        python_exe = os.path.join(venv_dir, "Scripts", "python.exe")
        pip_exe = os.path.join(venv_dir, "Scripts", "pip.exe")
    else:  # macOS/Linux
        python_exe = os.path.join(venv_dir, "bin", "python")
        pip_exe = os.path.join(venv_dir, "bin", "pip")

    # 1. Create Virtual Environment if not exists
    if not os.path.exists(venv_dir):
        print(f"Creating virtual environment in: {venv_dir}...")
        try:
            subprocess.check_call([sys.executable, "-m", "venv", "venv"])
            print("Virtual environment created successfully.")
        except Exception as e:
            print(f"Error creating virtual environment: {e}")
            sys.exit(1)
            
    # 2. Install Dependencies
    requirements_path = os.path.join(base_dir, "requirements.txt")
    if os.path.exists(requirements_path):
        print("Installing/verifying packages in virtual environment...")
        try:
            subprocess.check_call([pip_exe, "install", "-r", requirements_path])
            print("Dependencies installed successfully.")
        except Exception as e:
            print(f"Error installing dependencies: {e}")
            sys.exit(1)
    else:
        print("Warning: requirements.txt not found. Skipping dependency installation.")
    
    # 3. Ensure static file directory tree exists
    static_dir = os.path.join(base_dir, "static")
    os.makedirs(os.path.join(static_dir, "css"), exist_ok=True)
    os.makedirs(os.path.join(static_dir, "js"), exist_ok=True)
    print("Frontend assets folder structure verified.")
    
    # 4. Start Server
    print("\n----------------------------------------------------")
    print("Starting FastAPI Uvicorn Server on http://127.0.0.1:8000")
    print("Press Ctrl+C to terminate.")
    print("----------------------------------------------------\n")
    
    try:
        subprocess.check_call([
            python_exe, "-m", "uvicorn", "main:app", 
            "--host", "127.0.0.1", "--port", "8000", "--reload"
        ])
    except KeyboardInterrupt:
        print("\nStopping server...")
    except Exception as e:
        print(f"Server execution error: {e}")

if __name__ == "__main__":
    run()
